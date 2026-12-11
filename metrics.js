(() => {
  'use strict';

  const started = performance.now();
  const result = {
    page: location.href,
    startedAt: new Date().toISOString(),
    userAgent: navigator.userAgent,
    paint: {}, lcp: null, lcpStatus: 'ожидает измерения',
    cls: 0, clsEntries: [], longTasks: [], tti: null, tbt: null,
    frames: { loadFps: null, scrollFps: null, scrollJankPercent: null, scrollFrames: 0, droppedFrames: 0, baselineFrameIntervalMs: null, baselineRefreshRateHz: null },
    interactions: [], interactionSummary: { inputLatencyMax: null, clickResponseMax: null, hoverResponseMax: null },
    inp: { value: null, p75: null, count: 0, method: 'лабораторная оценка по Event Timing' },
    inputLatency: [], eventEntries: [], gestures: { attempts: 0, recognized: 0, accuracyPercent: null, mouseAttempts: 0, penAttempts: 0, results: [], method: 'точность рассчитывается по Pointer Events с pointerType=touch при горизонтальных свайпах по карточкам тарифов; вертикальная прокрутка не учитывается' },
    memory: [], manual: { unusedCssRatePercent: null, cssTotalBytes: null, cssUnusedBytes: null, repaintCount: null, reflowCount: null, renderingNotes: '', coverageStatus: 'не измерено вручную', renderingStatus: 'не измерено вручную' }, audit: {}, notes: []
  };

  if (location.protocol === 'file:') {
    result.notes.push('Страница открыта через file://. Для корректной оценки размера JS/CSS запустите python -m http.server 8000 и откройте http://localhost:8000/index.html.');
  }

  const observers = [];
  const supported = type => !!(window.PerformanceObserver && PerformanceObserver.supportedEntryTypes?.includes(type));
  function observe(type, callback, options = {}) {
    if (!supported(type)) { result.notes.push(`${type}: API не поддерживается браузером`); return; }
    try {
      const observer = new PerformanceObserver(list => list.getEntries().forEach(callback));
      observer.observe({ type, buffered: true, ...options });
      observers.push(observer);
    } catch (error) { result.notes.push(`${type}: ${error.message}`); }
  }

  observe('paint', entry => { result.paint[entry.name] = +entry.startTime.toFixed(2); });
  observe('largest-contentful-paint', entry => {
    result.lcp = +entry.startTime.toFixed(2);
    result.lcpStatus = 'измерено';
  });
  observe('layout-shift', entry => {
    if (entry.hadRecentInput) return;
    result.clsEntries.push({
      value: +entry.value.toFixed(5),
      start: +entry.startTime.toFixed(2),
      sources: (entry.sources || []).map(source => ({
        element: source.node ? `${source.node.tagName.toLowerCase()}${source.node.id ? '#' + source.node.id : ''}${typeof source.node.className === 'string' && source.node.className.trim() ? '.' + source.node.className.trim().split(/\s+/).join('.') : ''}` : 'элемент не определён',
        previousRect: source.previousRect ? { x: Math.round(source.previousRect.x), y: Math.round(source.previousRect.y), width: Math.round(source.previousRect.width), height: Math.round(source.previousRect.height) } : null,
        currentRect: source.currentRect ? { x: Math.round(source.currentRect.x), y: Math.round(source.currentRect.y), width: Math.round(source.currentRect.width), height: Math.round(source.currentRect.height) } : null
      }))
    });
    updateCLS();
  });
  const syntheticWindows = [];
  observe('longtask', entry => {
    const synthetic = syntheticWindows.some(window => entry.startTime < window.end && entry.startTime + entry.duration > window.start);
    result.longTasks.push({ start: +entry.startTime.toFixed(2), duration: +entry.duration.toFixed(2), name: entry.name, synthetic });
  });
  observe('event', entry => {
    if (entry.interactionId && entry.duration > 0) result.eventEntries.push({ name: entry.name, duration: +entry.duration.toFixed(2), interactionId: entry.interactionId, start: +entry.startTime.toFixed(2), synthetic: syntheticWindows.some(window => entry.startTime < window.end && entry.startTime + entry.duration > window.start) });
  }, { durationThreshold: 16 });

  // CLS рассчитывается по максимальному окну сессии: пауза >1 с или окно >5 с начинает новое.
  function updateCLS() {
    const entries = result.clsEntries.slice().sort((a, b) => a.start - b.start);
    let session = 0, maxSession = 0, sessionStart = 0, previous = 0;
    for (const entry of entries) {
      if (!session || entry.start - previous > 1000 || entry.start - sessionStart > 5000) {
        session = entry.value;
        sessionStart = entry.start;
      } else session += entry.value;
      previous = entry.start;
      maxSession = Math.max(maxSession, session);
    }
    result.cls = +maxSession.toFixed(4);
  }

  function sampleMemory() {
    const memory = performance.memory;
    if (memory) result.memory.push({ at: +(performance.now() - started).toFixed(0), usedJSHeapSize: memory.usedJSHeapSize, totalJSHeapSize: memory.totalJSHeapSize });
  }

  function getRules() {
    const selectors = [];
    function walk(rules) {
      for (const rule of rules) {
        if (rule.selectorText) selectors.push(rule.selectorText);
        else if (rule.cssRules) { try { walk(rule.cssRules); } catch (_) {} }
      }
    }
    for (const sheet of [...document.styleSheets]) {
      try { walk(sheet.cssRules); }
      catch (_) { result.notes.push('Часть CSS недоступна для анализа (cross-origin)'); }
    }
    return selectors;
  }

  function removeWhere(selector) {
    // :where() имеет нулевую специфичность вместе со всем содержимым.
    let output = '', i = 0;
    while (i < selector.length) {
      const start = selector.indexOf(':where(', i);
      if (start < 0) { output += selector.slice(i); break; }
      output += selector.slice(i, start);
      let depth = 1, j = start + 7;
      while (j < selector.length && depth) { if (selector[j] === '(') depth++; else if (selector[j] === ')') depth--; j++; }
      i = j;
    }
    return output;
  }
  function splitSelectorList(selectorText) {
    const parts = []; let start = 0, depth = 0, quote = '';
    for (let i = 0; i < selectorText.length; i++) {
      const char = selectorText[i];
      if (quote) { if (char === quote && selectorText[i - 1] !== '\\') quote = ''; continue; }
      if (char === '"' || char === "'") { quote = char; continue; }
      if (char === '(' || char === '[') depth++;
      else if (char === ')' || char === ']') depth = Math.max(0, depth - 1);
      else if (char === ',' && depth === 0) { parts.push(selectorText.slice(start, i)); start = i + 1; }
    }
    parts.push(selectorText.slice(start)); return parts;
  }
  function specificity(selector) {
    const s = removeWhere(selector).replace(/"[^"]*"|'[^']*'/g, '');
    const ids = (s.match(/#[\w-]+/g) || []).length;
    const classes = (s.match(/\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+/g) || []).length;
    const without = s.replace(/#[\w-]+|\.[\w-]+|\[[^\]]+\]|::?[\w-]+(?:\([^)]*\))?/g, ' ');
    const elements = (without.match(/(^|[\s>+~])\s*[a-zA-Z][\w-]*/g) || []).length;
    return [ids, classes, elements];
  }

  // Аудит разбит на небольшие пакеты: массовые getComputedStyle во время
  // первоначальной отрисовки могли создавать лишнюю нагрузку на главный поток.
  async function audit() {
    const nodes = [...document.querySelectorAll('*')];
    let depth = 0;
    for (let i = 0; i < nodes.length; i++) {
      const element = nodes[i];
      let current = 0;
      for (let node = element; node && node !== document; node = node.parentElement) current++;
      depth = Math.max(depth, current);
      if (i > 0 && i % 80 === 0) await new Promise(resolve => requestAnimationFrame(resolve));
    }
    const selectors = getRules();
    const allSpecificities = selectors.flatMap(selector => splitSelectorList(selector).map(part => specificity(part.trim())));
    const max = allSpecificities.sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2])[0] || [0, 0, 0];
    const transitions = [];
    for (let i = 0; i < nodes.length; i++) {
      const element = nodes[i];
      const style = getComputedStyle(element);
      const name = element.tagName.toLowerCase() + (typeof element.className === 'string' && element.className.trim() ? '.' + element.className.trim().split(/\s+/).join('.') : '');
      if (style.transitionDuration && style.transitionDuration !== '0s') transitions.push({ element: name, kind: 'transition', duration: style.transitionDuration });
      if (style.animationDuration && style.animationDuration !== '0s') transitions.push({ element: name, kind: 'animation', duration: style.animationDuration });
      if (i > 0 && i % 30 === 0) await new Promise(resolve => requestAnimationFrame(resolve));
    }
    const resources = performance.getEntriesByType('resource');
    const codeResources = resources.filter(resource => /\.(?:js|css)$/i.test(new URL(resource.name, location.href).pathname));
    const codeResourceBytes = codeResources.reduce((sum, resource) => sum + (resource.transferSize || 0), 0);
    const encodedCodeBytes = codeResources.reduce((sum, resource) => sum + (resource.encodedBodySize || 0), 0);
    const tokenValues = new Set(['0.15s', '0.25s', '0.4s', '150ms', '250ms', '400ms']);
    result.audit = {
      domSize: nodes.length, domDepth: depth, cssRules: selectors.length,
      cssSpecificityMax: max.join('-'),
      bundleResources: codeResources.map(resource => ({
        name: new URL(resource.name, location.href).pathname.split('/').pop(),
        transferSizeBytes: resource.transferSize || 0,
        encodedBodySizeBytes: resource.encodedBodySize || 0,
        decodedBodySizeBytes: resource.decodedBodySize || 0
      })),
      jsCssTransferBytes: codeResourceBytes,
      jsCssEncodedBodyBytes: encodedCodeBytes,
      bundleSizeStatus: codeResources.length && (codeResourceBytes > 0 || encodedCodeBytes > 0) ? 'измерено' : 'не измерено: запустите страницу через localhost и повторите замер',
      resourceCount: resources.length,
      animationDurations: [...new Set(transitions.map(item => item.duration))],
      transitionCount: transitions.filter(item => item.kind === 'transition').length,
      animationCount: transitions.filter(item => item.kind === 'animation').length,
      animationTokenMatchPercent: transitions.length ? +(transitions.filter(item => item.duration.split(',').every(value => tokenValues.has(value.trim()))).length / transitions.length * 100).toFixed(1) : 100,
      durationAudit: transitions,
      viewport: !!document.querySelector('meta[name="viewport"]'),
      touchAction: getComputedStyle(document.documentElement).touchAction,
      performanceMemoryAvailable: !!performance.memory
    };
  }

  function median(values) {
    if (!values.length) return 1000 / 60;
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  // Сначала измеряется фактический интервал requestAnimationFrame в текущем браузере.
  // Это позволяет не считать стабильные 30 Гц пропущенными кадрами на устройстве,
  // где браузер/экран действительно выдаёт callbacks с таким интервалом.
  function frameCounter(duration = 2000) {
    return new Promise(resolve => {
      let first = null, last = null, frames = 0;
      const intervalsMs = [];
      const tick = time => {
        if (first === null) first = time;
        if (last !== null) intervalsMs.push(time - last);
        last = time; frames++;
        if (time - first < duration) requestAnimationFrame(tick);
        else {
          const elapsed = Math.max(1, last - first);
          const intervals = Math.max(0, frames - 1);
          const baselineInterval = median(intervalsMs);
          const expected = Math.max(intervals, Math.round(elapsed / baselineInterval));
          const missed = Math.max(0, expected - intervals);
          resolve({
            fps: +(intervals / (elapsed / 1000)).toFixed(1), frames,
            expectedFrames: expected, dropped: missed,
            jankPercent: +(missed / Math.max(1, expected) * 100).toFixed(2),
            baselineFrameIntervalMs: +baselineInterval.toFixed(2),
            baselineRefreshRateHz: +(1000 / baselineInterval).toFixed(1)
          });
        }
      };
      requestAnimationFrame(tick);
    });
  }

  const eventTypes = ['pointerdown', 'click', 'mouseover', 'input', 'keydown', 'touchstart'];
  eventTypes.forEach(type => document.addEventListener(type, event => {
    if (type === 'mouseover' && event.relatedTarget && event.target.contains(event.relatedTarget)) return;
    const start = performance.now();
    requestAnimationFrame(() => {
      const latency = +(performance.now() - start).toFixed(2);
      const testButtonClick = type === 'click' && event.target instanceof Element && !!event.target.closest('#longTaskTest');
      const synthetic = testButtonClick || syntheticWindows.some(window => start < window.end && start >= window.start);
      result.inputLatency.push({ event: type, latency, synthetic });
      if (['click', 'pointerdown', 'input', 'keydown', 'touchstart'].includes(type)) result.interactions.push({ event: type, latency, synthetic });
    });
  }, { capture: true, passive: true }));

  function calculate() {
    // Fallback для браузеров, в которых buffered LCP не был доставлен наблюдателем.
    if (result.lcp === null) {
      const entries = performance.getEntriesByType('largest-contentful-paint');
      if (entries.length) { result.lcp = +entries[entries.length - 1].startTime.toFixed(2); result.lcpStatus = 'измерено через Performance Timeline'; }
      else if (document.readyState === 'complete' && performance.now() - started > 3000) result.lcpStatus = 'нет записи LCP; проверить в Performance';
    }
    const fcp = result.paint['first-contentful-paint'];
    if (fcp != null) {
      const tasks = result.longTasks.filter(task => task.duration > 50 && !task.synthetic).slice().sort((a, b) => a.start - b.start);
      let quietStart = fcp;
      for (const task of tasks) {
        if (task.start + task.duration <= quietStart) continue;
        if (task.start <= quietStart + 5000) quietStart = task.start + task.duration;
        else break;
      }
      const quietEnd = quietStart + 5000;
      result.tti = performance.now() >= quietEnd ? +quietEnd.toFixed(2) : null;
      result.ttiQuietWindowConfirmed = result.tti !== null;
      result.tbt = result.tti === null ? null : +tasks.filter(task => task.start >= fcp && task.start < result.tti).reduce((sum, task) => sum + Math.max(0, task.duration - 50), 0).toFixed(2);
    }
    updateCLS();
    const byInteraction = new Map();
    result.eventEntries.filter(entry => !entry.synthetic).forEach(entry => byInteraction.set(entry.interactionId, Math.max(byInteraction.get(entry.interactionId) || 0, entry.duration))); 
    const durations = [...byInteraction.values()].sort((a, b) => a - b);
    if (durations.length) {
      const index = Math.min(durations.length - 1, Math.ceil(durations.length * 0.75) - 1);
      result.inp = { value: durations[index], p75: durations[index], max: durations[durations.length - 1], count: durations.length, method: 'лабораторная оценка: максимальная длительность Event Timing для каждого interactionId; итоговое значение — p75 nearest-rank' };
    }
    const summarize = values => values.length ? {
      count: values.length,
      average: +(values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(2),
      max: +Math.max(...values).toFixed(2)
    } : { count: 0, average: null, max: null };
    const realLatency = result.inputLatency.filter(item => !item.synthetic);
    result.interactionSummary = {
      inputLatency: summarize(realLatency.filter(item => ['pointerdown', 'touchstart', 'keydown', 'input'].includes(item.event)).map(item => item.latency)),
      clickResponse: summarize(realLatency.filter(item => item.event === 'click').map(item => item.latency)),
      hoverResponse: summarize(realLatency.filter(item => item.event === 'mouseover').map(item => item.latency))
    };
    result.audit.measurementTimeSeconds = +((performance.now() - started) / 1000).toFixed(1);
  }

  function download(name, data, type) {
    const url = URL.createObjectURL(new Blob([data], { type }));
    const link = document.createElement('a'); link.href = url; link.download = name; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function csv() {
    const rows = [['metric', 'value'], ...Object.entries(result).map(([key, value]) => [key, JSON.stringify(value)])];
    return '\ufeff' + rows.map(row => row.map(value => '"' + String(value).replaceAll('"', '""') + '"').join(';')).join('\r\n');
  }
  function refresh() { calculate(); pre.textContent = JSON.stringify(result, null, 2); }

  sampleMemory();
  const memoryTimer = setInterval(sampleMemory, 5000);
  const panel = document.querySelector('#uiMetricsPanel');
  if (!panel) {
    result.notes.push('Не найдена статическая панель измерений #uiMetricsPanel');
    return;
  }
  const pre = panel.querySelector('#metricsPreview');

  // Результаты Coverage и Rendering вводятся после ручной проверки в DevTools.
  const manualInputs = ['cssTotalBytes', 'cssUnusedBytes', 'repaintCount', 'reflowCount', 'renderingNotes'];
  manualInputs.forEach(id => {
    const input = panel.querySelector(`#${id}`);
    if (!input) return;
    input.addEventListener('input', () => {
      const value = input.type === 'number' ? (input.value === '' ? null : Number(input.value)) : input.value;
      if (id === 'cssTotalBytes') result.manual.cssTotalBytes = value;
      if (id === 'cssUnusedBytes') result.manual.cssUnusedBytes = value;
      if (id === 'repaintCount') result.manual.repaintCount = value;
      if (id === 'reflowCount') result.manual.reflowCount = value;
      if (id === 'renderingNotes') result.manual.renderingNotes = value;
      const total = result.manual.cssTotalBytes, unused = result.manual.cssUnusedBytes;
      result.manual.unusedCssRatePercent = Number.isFinite(total) && Number.isFinite(unused) && total > 0 && unused >= 0 && unused <= total
        ? +(unused / total * 100).toFixed(2) : null;
      result.manual.coverageStatus = result.manual.unusedCssRatePercent === null ? 'не измерено вручную' : 'измерено через DevTools Coverage';
      result.manual.renderingStatus = result.manual.repaintCount !== null && result.manual.reflowCount !== null
        ? 'значения внесены по результатам DevTools Performance/Rendering' : 'не измерено вручную';
      refresh();
    });
  });

  const gesturePrompt = panel.querySelector('#gesturePrompt');
  const gestureResult = panel.querySelector('#gestureResult');
  const tariffCards = document.querySelector('#tariffs .cards.three');
  const expectedDirections = ['left', 'right'];
  const directionLabels = { left: 'влево', right: 'вправо' };
  let expectedIndex = 0;
  let gestureStart = null;
  let activeTariffIndex = 1;
  const tariffItems = [...tariffCards.querySelectorAll('.tariff')];

  function showActiveTariff(index) {
    activeTariffIndex = (index + tariffItems.length) % tariffItems.length;
    tariffItems.forEach((item, i) => {
      item.classList.toggle('swipe-active', i === activeTariffIndex);
      item.setAttribute('aria-current', i === activeTariffIndex ? 'true' : 'false');
    });
    const tariffName = tariffItems[activeTariffIndex].querySelector('h3')?.textContent.trim();
    document.dispatchEvent(new CustomEvent('tariffswipeselect', { detail: { tariff: tariffName } }));
  }

  // Жесты проверяются на существующих карточках тарифов, а не в отдельной тестовой зоне.
  // touch-action: pan-y сохраняет обычную вертикальную прокрутку страницы.
  tariffCards.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.pointerType !== 'touch') return;
    gestureStart = { x: event.clientX, y: event.clientY, id: event.pointerId, pointerType: event.pointerType };
    try { tariffCards.setPointerCapture(event.pointerId); } catch (_) { /* захват может быть недоступен */ }
  });

  tariffCards.addEventListener('pointerup', event => {
    if (!gestureStart || gestureStart.id !== event.pointerId) return;
    const dx = event.clientX - gestureStart.x;
    const dy = event.clientY - gestureStart.y;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    const distance = Math.hypot(dx, dy);
    gestureStart = null;

    // Вертикальная прокрутка и короткие/диагональные движения не считаются свайпами.
    if (distance < 35 || absX < absY * 1.2) return;
    const direction = dx > 0 ? 'right' : 'left';
    const expected = expectedDirections[expectedIndex % expectedDirections.length];
    const recognized = direction === expected;
    result.gestures.attempts++;
    if (recognized) {
      result.gestures.recognized++;
      expectedIndex++;
      showActiveTariff(activeTariffIndex + (direction === 'left' ? 1 : -1));
    }
    result.gestures.results.push({ expected, direction, distance: +distance.toFixed(1), pointerType: 'touch', recognized });
    result.gestures.accuracyPercent = +(result.gestures.recognized / result.gestures.attempts * 100).toFixed(1);
    const nextExpected = expectedDirections[expectedIndex % expectedDirections.length];
    gesturePrompt.textContent = recognized
      ? `Свайп ${directionLabels[direction]} распознан, карточка тарифа переключена. Следующий свайп: ${directionLabels[nextExpected]}.`
      : `Распознано направление ${directionLabels[direction]}, ожидалось ${directionLabels[expected]}. Повторите свайп ${directionLabels[expected]}.`;
    gestureResult.textContent = `Сенсорных попыток: ${result.gestures.attempts}; правильно распознано: ${result.gestures.recognized}; точность: ${result.gestures.accuracyPercent}%`;
    refresh();
  });

  const cancelGesture = event => {
    if (!gestureStart || (event.pointerId !== undefined && gestureStart.id !== event.pointerId)) return;
    gestureStart = null;
  };
  tariffCards.addEventListener('pointercancel', cancelGesture);
  tariffCards.addEventListener('lostpointercapture', cancelGesture);

  panel.querySelector('#scrollTest').onclick = async () => {
    const button = panel.querySelector('#scrollTest'); button.disabled = true;
    const root = document.documentElement;
    const originalY = window.scrollY;
    const oldBehavior = root.style.scrollBehavior;
    const maxScroll = Math.max(0, root.scrollHeight - innerHeight);
    if (maxScroll < 20) {
      result.notes.push('Scroll jank: недостаточная высота страницы для прокрутки');
      button.disabled = false; refresh(); return;
    }
    root.style.scrollBehavior = 'auto';
    window.scrollTo({ top: 0, behavior: 'instant' });
    await new Promise(resolve => setTimeout(resolve, 250));
    const duration = 3000;
    let first = null, last = null, callbacks = 0, maxGap = 0;
    await new Promise(resolve => {
      const tick = time => {
        if (first === null) first = time;
        if (last !== null) maxGap = Math.max(maxGap, time - last);
        last = time; callbacks++;
        const progress = Math.min(1, (time - first) / duration);
        window.scrollTo({ top: Math.round(maxScroll * progress), behavior: 'instant' });
        if (progress < 1) requestAnimationFrame(tick); else resolve();
      };
      requestAnimationFrame(tick);
    });
    const elapsed = Math.max(1, last - first);
    const callbackIntervals = Math.max(0, callbacks - 1);
    const baselineInterval = result.frames.baselineFrameIntervalMs || (1000 / 60);
    const expectedFrames = Math.max(callbackIntervals, Math.round(elapsed / baselineInterval));
    const dropped = Math.max(0, expectedFrames - callbackIntervals);
    result.frames.scrollFrames = callbacks;
    result.frames.scrollExpectedFrames = expectedFrames;
    result.frames.droppedFrames = dropped;
    result.frames.scrollFps = +(callbackIntervals / (elapsed / 1000)).toFixed(1);
    result.frames.scrollJankPercent = +(dropped / Math.max(1, expectedFrames) * 100).toFixed(2);
    result.frames.scrollMaxFrameGapMs = +maxGap.toFixed(1);
    result.frames.scrollTestDurationMs = +elapsed.toFixed(1);
    window.scrollTo({ top: originalY, behavior: 'instant' });
    root.style.scrollBehavior = oldBehavior;
    button.disabled = false; refresh();
  };

  panel.querySelector('#metricsJson').onclick = () => { refresh(); download('ui-metrics.json', JSON.stringify(result, null, 2), 'application/json'); };
  panel.querySelector('#metricsCsv').onclick = () => { refresh(); download('ui-metrics.csv', csv(), 'text/csv;charset=utf-8'); };
  panel.querySelector('#longTaskTest').onclick = () => {
    const start = performance.now();
    const windowInfo = { start, end: start + 350 };
    syntheticWindows.push(windowInfo);
    while (performance.now() - start < 300) {}
    windowInfo.end = performance.now() + 100;
    panel.querySelector('#longTaskResult').textContent = 'Искусственная задача отмечена как synthetic. Она сохранится в longTasks, но не учитывается при расчёте учебных TTI и TBT.';
    setTimeout(refresh, 500);
  };

  (async () => {
    const load = await frameCounter(2000);
    result.frames.loadFps = load.fps;
    result.frames.loadFrames = load.frames;
    result.frames.loadDroppedFrames = load.dropped;
    result.frames.loadJankPercent = load.jankPercent;
    result.frames.baselineFrameIntervalMs = load.baselineFrameIntervalMs;
    result.frames.baselineRefreshRateHz = load.baselineRefreshRateHz;
    if (document.visibilityState !== 'visible') result.notes.push('Замер FPS выполнен, когда вкладка не была активной; повторите измерение в активной вкладке.');
    refresh();
    // Тяжёлый аудит DOM/CSS запускается после двухсекундного замера FPS,
    // чтобы сам измерительный код не ухудшал результат loadFps.
    await new Promise(resolve => setTimeout(resolve, 250));
    await audit();
    refresh();
  })();

  const refreshTimer = setInterval(refresh, 2000);
  window.addEventListener('pagehide', () => {
    clearInterval(memoryTimer); clearInterval(refreshTimer);
    observers.forEach(observer => observer.disconnect());
  });
  window.UI_METRICS = result;
})();
