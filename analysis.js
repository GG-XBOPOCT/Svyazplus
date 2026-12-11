(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const STORE = 'svyazplus_lr5_events_v2';
  let data = [];
  let sessions = [];
  let steps = [];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const time = v => v ? new Date(v).toLocaleString('ru-RU') : '—';
  const seconds = n => Number.isFinite(n) ? n.toFixed(2) : '—';
  const roleLabel = role => ({guest:'Гость',subscriber:'Абонент',technical_consultant:'Технический консультант-продавец',content_manager:'Контент-менеджер'}[role] || role || '—');
  function process() {
    const groups = new Map();
    data.forEach(e => { if (e.scenario_id) { if (!groups.has(e.scenario_id)) groups.set(e.scenario_id, []); groups.get(e.scenario_id).push(e); } });
    sessions = []; const stepAgg = new Map(); const intervalRows = [];
    for (const [id, arr0] of groups) {
      const arr = [...arr0].sort((a,b) => Date.parse(a.timestamp)-Date.parse(b.timestamp));
      const start = arr.find(e => e.action === 'scenario_started');
      const end = [...arr].reverse().find(e => e.action === 'scenario_finished');
      const startMs = start ? Date.parse(start.timestamp) : NaN;
      const endMs = end ? Date.parse(end.timestamp) : NaN;
      const duration = Number.isFinite(startMs) && Number.isFinite(endMs) ? (endMs-startMs)/1000 : null;
      const completed = arr.filter(e => e.step_id && e.outcome === 'success').sort((a,b) => (a.step_order||0)-(b.step_order||0));
      const errors = arr.filter(e => ['error','out_of_order'].includes(e.outcome));
      const expected = Number(start?.details?.expected_steps || completed.length);
      const outcome = end?.outcome || 'incomplete';
      sessions.push({id, participant:start?.participant_id || arr[0].participant_id || '—', role:start?.actor_role || arr[0].actor_role || '—', label:start?.scenario_name || arr[0].scenario_name || id, start:start?.timestamp, duration, completed:completed.length, expected, errors:errors.length, outcome});
      let previous = startMs;
      for (const ev of completed) {
        const current = Date.parse(ev.timestamp);
        const dt = Number.isFinite(previous) && Number.isFinite(current) ? (current-previous)/1000 : null;
        const key = `${ev.scenario_name||id}|${ev.step_id}`;
        if (!stepAgg.has(key)) stepAgg.set(key, {scenario:ev.scenario_name||id, step_id:ev.step_id, name:ev.step_name||ev.action, operator:ev.goms_operator||'—', values:[], errors:0});
        const a = stepAgg.get(key); if (dt !== null && dt >= 0) a.values.push(dt);
        intervalRows.push({participant:ev.participant_id, label:ev.scenario_name||id, step:ev.step_id, action:ev.action, delta:dt, outcome:ev.outcome});
        previous = current;
      }
      for (const e of errors) {
        if (e.step_id) {
          const key = `${e.scenario_name||id}|${e.step_id}`;
          if (!stepAgg.has(key)) stepAgg.set(key, {scenario:e.scenario_name||id, step_id:e.step_id, name:e.step_name||e.action, operator:e.goms_operator||'—', values:[], errors:0});
          stepAgg.get(key).errors += 1;
        }
        intervalRows.push({participant:e.participant_id,label:e.scenario_name||id,step:e.step_id||'—',action:e.action,delta:null,outcome:e.outcome});
      }
    }
    steps = [...stepAgg.values()].sort((a,b) => a.scenario.localeCompare(b.scenario,'ru') || a.step_id.localeCompare(b.step_id));
    const completedSessions = sessions.filter(s => s.outcome === 'success' && s.duration !== null);
    $('#eventCount').textContent = data.length;
    $('#sessionCount').textContent = sessions.length;
    $('#successRate').textContent = sessions.length ? `${Math.round(100*sessions.filter(s=>s.outcome==='success').length/sessions.length)}%` : '—';
    $('#averageTime').textContent = completedSessions.length ? `${seconds(completedSessions.reduce((sum,s)=>sum+s.duration,0)/completedSessions.length)} с` : '—';
    $('#scenarioRows').innerHTML = sessions.length ? sessions.map(s=>`<tr><td>${esc(s.participant)}</td><td>${esc(roleLabel(s.role))}</td><td>${esc(s.label)}</td><td>${esc(time(s.start))}</td><td>${seconds(s.duration)}</td><td>${s.completed}/${s.expected}</td><td>${s.errors}</td><td class="${s.outcome==='success'?'success':'fail'}">${s.outcome==='success'?'Успешно':s.outcome==='abandoned'?'Прерван':'Неполный'}</td></tr>`).join('') : '<tr><td colspan="8">В журнале нет сценариев.</td></tr>';
    $('#stepRows').innerHTML = steps.length ? steps.map(s=>`<tr><td>${esc(s.scenario)}</td><td>${esc(s.step_id)}</td><td>${esc(s.name)}</td><td>${s.values.length?seconds(s.values.reduce((x,y)=>x+y,0)/s.values.length):'—'}</td><td>${s.values.length}</td><td>${s.errors}</td><td>${esc(s.operator)}</td></tr>`).join('') : '<tr><td colspan="7">Нет данных.</td></tr>';
    $('#intervalRows').innerHTML = intervalRows.length ? intervalRows.map(r=>`<tr><td>${esc(r.participant)}</td><td>${esc(r.label)}</td><td>${esc(r.step)}</td><td>${esc(r.action)}</td><td>${seconds(r.delta)}</td><td>${esc(r.outcome)}</td></tr>`).join('') : '<tr><td colspan="6">Нет данных.</td></tr>';
  }
  function parseJsonl(text) {
    const lines=text.split(/\r?\n/).filter(x=>x.trim()); const parsed=[]; const errors=[];
    lines.forEach((line,i)=>{try{parsed.push(JSON.parse(line));}catch{errors.push(i+1);}});
    const scenarioRows=parsed.filter(e=>e&&e.scenario_id);
    const ignored=parsed.length-scenarioRows.length;
    data=scenarioRows; process();
    $('#loadedCount').textContent=`Загружено событий сценариев: ${scenarioRows.length}.`+
      (ignored?` Исключено событий вне сценария: ${ignored}.`:'')+
      (errors.length?` Ошибки формата в строках: ${errors.join(', ')}.`:'');
  }
  $('#fileInput').addEventListener('change', async e => { const f=e.target.files?.[0]; if(f) parseJsonl(await f.text()); });
  $('#loadLocal').addEventListener('click',()=>{try{
    const saved=JSON.parse(localStorage.getItem(STORE)||'[]');
    data=Array.isArray(saved)?saved.filter(e=>e&&e.scenario_id):[];
    process(); $('#loadedCount').textContent=`Загружено из localStorage: ${data.length} событий всех сохранённых сеансов.`;
  }catch{$('#loadedCount').textContent='Не удалось прочитать локальный журнал.';}});
  $('#exportCsv').addEventListener('click',()=>{
    const fields=['Участник','Роль','Сценарий','Начало','Время_с','Шаги','Ожидалось','Ошибки','Результат'];
    const rows=[fields,...sessions.map(s=>[s.participant,roleLabel(s.role),s.label,s.start||'',s.duration===null?'':s.duration.toFixed(2),s.completed,s.expected,s.errors,s.outcome])];
    const csv='\ufeff'+rows.map(r=>r.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(';')).join('\r\n');
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='svyazplus_analysis.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
})();
