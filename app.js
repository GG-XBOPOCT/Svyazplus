(() => {
  'use strict';
  const STORE = 'svyazplus_lr5_events_v2';
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  // При загрузке оставляем только последний сценарий из старого журнала.
  let events = [];
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) || '[]');
    const lastStart = [...saved].reverse().find(e => e && e.action === 'scenario_started' && e.scenario_id);
    events = Array.isArray(saved) ? saved.filter(e => e && e.scenario_id) : [];
  } catch { events = []; }
  let active = null;
  let selectedTariff = 'Дом 300';
  let guestAddressLogged = false;

  const scenarioDefs = {
    guest: {
      role: 'guest', label: 'Гость: тариф и заявка',
      steps: [
        ['G1','Выбрать тариф', 'select_tariff', 'K+M+B'],
        ['G2','Ввести адрес подключения', 'enter_address', 'P+0,28N'],
        ['G3','Проверить доступность подключения', 'check_coverage', 'M+P+B'],
        ['G4','Открыть форму заявки', 'open_application_form', 'P+B'],
        ['G5','Заполнить Ф.И.О. и телефон', 'complete_application_data', 'P+0,28N'],
        ['G6','Отправить заявку', 'submit_connection_request', 'P+B']
      ]
    },
    subscriber: {
      role: 'subscriber', label: 'Абонент: кабинет и поддержка',
      steps: [
        ['S1','Открыть личный кабинет', 'open_account_login', 'K+M+B'],
        ['S2','Войти в личный кабинет', 'login_demo_account', 'P+B'],
        ['S3','Просмотреть начисления', 'view_account_balance', 'M+P+B'],
        ['S4','Открыть форму поддержки', 'open_support_form', 'P+B'],
        ['S5','Заполнить сообщение', 'complete_support_message', 'P+0,28N'],
        ['S6','Отправить обращение', 'submit_support_request', 'P+B']
      ]
    },
    consultant: {
      role: 'technical_consultant', label: 'Консультант: обработка заявки',
      steps: [
        ['C1','Открыть панель сотрудников', 'open_employee_login', 'K+M+B'],
        ['C2','Войти как консультант', 'login_employee_demo', 'P+B'],
        ['C3','Просмотреть список заявок', 'view_customer_requests', 'M+P+B'],
        ['C4','Открыть заявку № 1042', 'select_customer_request', 'P+B'],
        ['C5','Изменить статус заявки', 'update_request_status', 'M+P+B']
      ]
    },
    content: {
      role: 'content_manager', label: 'Контент-менеджер: изменение услуги',
      steps: [
        ['M1','Открыть панель сотрудников', 'open_employee_login', 'K+M+B'],
        ['M2','Войти как контент-менеджер', 'login_employee_demo', 'P+B'],
        ['M3','Открыть редактор услуги', 'view_content_editor', 'M+P+B'],
        ['M4','Изменить описание услуги', 'edit_service_description', 'P+0,28N'],
        ['M5','Сохранить изменения', 'save_service_description', 'P+B']
      ]
    }
  };

  function persist() { localStorage.setItem(STORE, JSON.stringify(events)); }
  function nowIso() { return new Date().toISOString(); }
  function currentStep() { return active ? active.steps[active.index] : null; }
  function record(action, objectType='interface', objectId='', outcome='success', details={}, step=null) {
    // Действия вне активного тестирования не загрязняют журнал.
    if (!active) return null;
    const item = {
      timestamp: nowIso(),
      participant_id: active?.participantId || 'NO_SESSION',
      participant_experience: active?.experience || null,
      actor_id: active?.participantId || 'visitor',
      actor_role: active?.role || 'visitor',
      scenario_id: active?.id || null,
      scenario_name: active?.label || null,
      step_id: step?.[0] || null,
      step_order: step ? active.index + 1 : null,
      step_name: step?.[1] || null,
      goms_operator: step?.[3] || null,
      action,
      object_type: objectType,
      object_id: String(objectId || ''),
      outcome,
      details
    };
    events.push(item); persist(); return item;
  }
  function updateProgress() {
    if (!active) return;
    const count = active.index, total = active.steps.length;
    $('#progressBar').style.width = `${100 * count / total}%`;
    $('#progressLabel').textContent = `Выполнено шагов: ${count} из ${total}`;
    const next = currentStep();
    $('#testHint').textContent = next ? `Следующий шаг: ${next[1]}. Завершение доступно в любой момент, но незаконченный сценарий будет отмечен как неполный.` : 'Все обязательные шаги выполнены. Завершите сценарий.';
    $('#testStatus').textContent = `Активен сценарий: ${active.label} · участник ${active.participantId}`;
  }
  function completeStep(action, objectType, objectId, details={}) {
    if (!active) return record(action, objectType, objectId, 'success', details);
    const step = currentStep();
    if (!step) return record(action, objectType, objectId, 'success', details);
    if (step[2] !== action) {
      record(action, objectType, objectId, 'out_of_order', {...details, expected_action: step[2], expected_step: step[0]}, step);
      return false;
    }
    record(action, objectType, objectId, 'success', details, step);
    active.index += 1;
    updateProgress();
    return true;
  }
  function fail(action, objectType, objectId, message, details={}) {
    record(action, objectType, objectId, 'error', {message, ...details}, currentStep());
    const hint = $('#testHint');
    hint.textContent = `Ошибка выполнения: ${message}. Исправьте данные и повторите действие.`;
    hint.classList.add('error-note');
  }
  function startScenario(key) {
    if (active) finishScenario('interrupted');
    // История всех сеансов сохраняется до явной очистки журнала.
    persist();
    if (key === 'guest') guestAddressLogged = false;
    const definition = scenarioDefs[key];
    const participantId = $('#participantId').value.trim();
    if (!participantId) { alert('Введите обезличенный код участника, например P01.'); return; }
    active = {
      id: `${key}_${Date.now()}_${Math.random().toString(36).slice(2,7)}`,
      base: key, label: definition.label, role: definition.role,
      participantId, experience: $('#participantExperience').value,
      startMs: Date.now(), index: 0, steps: definition.steps
    };
    $('#finishTest').disabled = false;
    $('#testHint').classList.remove('error-note');
    record('scenario_started', 'scenario', active.id, 'success', {
      label: active.label, expected_steps: active.steps.length,
      experience: active.experience, data_kind: 'browser_session'
    });
    updateProgress();
    if (key === 'guest') $('#tariffs').scrollIntoView({behavior:'smooth'});
    if (key === 'subscriber') openAccount();
    if (key === 'consultant' || key === 'content') openStaff(key);
  }
  function finishScenario(reason='participant_finished') {
    if (!active) return;
    const ended = Date.now();
    const total = active.steps.length;
    const completed = active.index;
    const outcome = completed === total && reason === 'participant_finished' ? 'success' : (reason === 'interrupted' ? 'abandoned' : 'incomplete');
    const snapshot = { id: active.id, label: active.label, participantId: active.participantId, duration: (ended-active.startMs)/1000, completed, total, outcome };
    record('scenario_finished','scenario',active.id,outcome,{
      duration_seconds: Number(snapshot.duration.toFixed(3)),
      completed_steps: completed, expected_steps: total,
      missing_steps: active.steps.slice(active.index).map(s=>s[0]), finish_reason: reason
    });
    $('#testStatus').textContent = `${outcome==='success'?'Сценарий выполнен':outcome==='abandoned'?'Сценарий прерван':'Сценарий завершён не полностью'}: ${snapshot.label}`;
    $('#testHint').textContent = `Участник ${snapshot.participantId}: выполнено ${completed} из ${total} шагов; время ${snapshot.duration.toFixed(2)} с. Результат записан в журнал.`;
    $('#progressBar').style.width = `${100*completed/total}%`;
    $('#progressLabel').textContent = `Выполнено шагов: ${completed} из ${total}`;
    $('#finishTest').disabled = true;
    active = null;
  }
  function openModal(title, html) { $('#modalTitle').textContent=title; $('#modalBody').innerHTML=html; $('#modal').classList.remove('hidden'); }
  function closeModal() { $('#modal').classList.add('hidden'); }
  function escapeAttr(value) { return String(value).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;'); }
  function openWorkspace(title, html) { $('#workspaceTitle').textContent=title; $('#workspaceBody').innerHTML=html; $('#workspace').classList.remove('hidden'); }

  function openApplicationForm() {
    if (!completeStep('open_application_form','modal','application_form')) return;
    openModal('Оформление заявки', `<p>Выбран тариф: <b>${escapeAttr(selectedTariff)}</b>.</p>
      <label>Фамилия, имя, отчество</label><input id="clientName" placeholder="Иванов Иван Иванович" autocomplete="off">
      <label>Контактный телефон</label><input id="clientPhone" placeholder="+7 900 000-00-00" autocomplete="off">
      <label>Адрес подключения</label><input id="clientAddress" value="${escapeAttr($('#address').value)}" placeholder="Город, улица, дом">
      <button class="btn" id="submitApplication">Отправить заявку</button><p class="modal-note">Используйте условные данные. В журнал записываются только длины полей, но не их содержимое.</p><p id="applicationError" class="error-note"></p>`);
    let applicationDataLogged = false;
    const markApplicationData = () => {
      const name=$('#clientName').value.trim(), phone=$('#clientPhone').value.trim(), address=$('#clientAddress').value.trim();
      if (!name || !phone || !address || applicationDataLogged) return;
      const details={name_length:name.length,phone_length:phone.length,address_length:address.length};
      if (active?.base === 'guest') applicationDataLogged = completeStep('complete_application_data','application','form',details);
      else { record('complete_application_data','application','form','success',details); applicationDataLogged=true; }
    };
    ['#clientName','#clientPhone','#clientAddress'].forEach(sel => $(sel).addEventListener('change',markApplicationData));
    $('#submitApplication').onclick = () => {
      const name=$('#clientName').value.trim(), phone=$('#clientPhone').value.trim(), address=$('#clientAddress').value.trim();
      if (!name || !phone || !address) { fail('complete_application_data','application','form','Заполните Ф.И.О., телефон и адрес.'); $('#applicationError').textContent='Заполните все три обязательных поля.'; return; }
      markApplicationData();
      if (active?.base === 'guest') {
        if (!applicationDataLogged) return;
        if (!completeStep('submit_connection_request','application',`app_${Date.now()}`,{tariff:selectedTariff})) return;
      } else record('submit_connection_request','application',`app_${Date.now()}`,'success',{tariff:selectedTariff});
      closeModal(); openWorkspace('Заявка отправлена', `<p>Заявка на тариф <b>${escapeAttr(selectedTariff)}</b> зарегистрирована.</p><span class="status-pill">Принята</span><p class="success-note">Демонстрационный результат: форма заполнена и заявка отправлена.</p>`);
    };
  }
  function openAccount() {
    if (active?.base === 'subscriber') { if (!completeStep('open_account_login','modal','account_login')) return; }
    else record('open_account_login','modal','account_login');
    openModal('Личный кабинет', `<p class="modal-note">Демонстрационный вход: проверка пароля и связь с сервером не выполняются.</p>
      <label>Номер договора</label><input id="contractNo" value="ДОГ-1042">
      <label>Телефон</label><input id="accountPhone" value="+7 900 000-00-00">
      <button class="btn" id="loginAccount">Войти в кабинет</button><p id="accountError" class="error-note"></p>`);
    $('#loginAccount').onclick = () => {
      if (!$('#contractNo').value.trim() || !$('#accountPhone').value.trim()) { fail('login_demo_account','account','subscriber_dashboard','Введите номер договора и телефон.'); $('#accountError').textContent='Заполните оба поля.'; return; }
      if (active?.base === 'subscriber') completeStep('login_demo_account','account','subscriber_dashboard'); else record('login_demo_account','account','subscriber_dashboard');
      closeModal();
      openWorkspace('Личный кабинет абонента', `<div class="row"><div class="metric"><span>Текущий баланс</span><strong>1 250 ₽</strong><small>Демонстрационные данные</small></div><div class="metric"><span>Тариф</span><strong>Дом 300</strong><small>650 ₽ / месяц</small></div><div class="metric"><span>Состояние</span><strong><span class="status-pill">Активен</span></strong></div></div>
        <div class="row"><button class="btn" id="viewBalance">Посмотреть начисления</button><button class="btn outline" id="openSupport">Обратиться в поддержку</button></div><div id="accountExtra"></div>`);
      $('#viewBalance').onclick = () => {
        if (active?.base === 'subscriber') completeStep('view_account_balance','account','account_balance'); else record('view_account_balance','account','account_balance');
        $('#accountExtra').innerHTML='<h3>Начисления за ноябрь</h3><p>Абонентская плата: 650 ₽. Оплачено: 650 ₽. Задолженность: 0 ₽.</p>';
      };
      $('#openSupport').onclick = supportForm;
    };
  }
  function supportForm() {
    if (active?.base === 'subscriber') { if (!completeStep('open_support_form','modal','support_form')) return; } else record('open_support_form','modal','support_form');
    openModal('Обращение в поддержку', `<label>Тема обращения</label><select id="supportTopic"><option>Вопрос по начислениям</option><option>Проблема с интернетом</option><option>Изменение тарифа</option></select>
      <label>Сообщение</label><textarea id="supportMessage" rows="4" placeholder="Введите текст обращения"></textarea>
      <button class="btn" id="sendSupport">Отправить обращение</button><p id="supportError" class="error-note"></p>`);
    let supportMessageLogged = false;
    const markSupportMessage = () => {
      const message=$('#supportMessage').value.trim();
      if (message.length < 5 || supportMessageLogged) return;
      if (active?.base === 'subscriber') supportMessageLogged = completeStep('complete_support_message','support','support_message',{message_length:message.length});
      else { record('complete_support_message','support','support_message','success',{message_length:message.length}); supportMessageLogged=true; }
    };
    $('#supportMessage').addEventListener('change',markSupportMessage);
    $('#sendSupport').onclick = () => {
      const message=$('#supportMessage').value.trim();
      if (message.length < 5) { fail('complete_support_message','support','support_message','Сообщение должно содержать не менее пяти символов.'); $('#supportError').textContent='Добавьте текст обращения.'; return; }
      markSupportMessage();
      if (active?.base === 'subscriber') {
        if (!supportMessageLogged) return;
        if (!completeStep('submit_support_request','support','support_2026_001',{topic:$('#supportTopic').value})) return;
      } else record('submit_support_request','support','support_2026_001','success',{topic:$('#supportTopic').value,message_length:message.length});
      closeModal(); openWorkspace('Обращение зарегистрировано', '<p>Обращение № SUP-2026-001 принято. Статус: <span class="status-pill">Новое</span></p>');
    };
  }
  function openStaff(kind) {
    if (active && active.base === kind) { if (!completeStep('open_employee_login','modal','employee_login')) return; } else record('open_employee_login','modal','employee_login');
    openModal('Рабочая панель сотрудников', `<p class="modal-note">Демонстрационный режим: проверка учётной записи не выполняется.</p>
      <label>Роль сотрудника</label><select id="staffRole"><option value="consultant" ${kind==='consultant'?'selected':''}>Технический консультант-продавец</option><option value="content" ${kind==='content'?'selected':''}>Контент-менеджер</option></select>
      <label>Имя пользователя</label><input id="staffName" value="staff_demo_01"><button class="btn" id="loginStaff">Открыть рабочую панель</button><p id="staffError" class="error-note"></p>`);
    $('#loginStaff').onclick = () => {
      const role=$('#staffRole').value;
      if (active && active.base === 'consultant' && role !== 'consultant') { fail('login_employee_demo','employee_panel',role,'Выберите роль технического консультанта.'); $('#staffError').textContent='Для этого задания выберите роль технического консультанта.'; return; }
      if (active && active.base === 'content' && role !== 'content') { fail('login_employee_demo','employee_panel',role,'Выберите роль контент-менеджера.'); $('#staffError').textContent='Для этого задания выберите роль контент-менеджера.'; return; }
      if (!$('#staffName').value.trim()) { fail('login_employee_demo','employee_panel',role,'Введите имя пользователя.'); $('#staffError').textContent='Введите имя пользователя.'; return; }
      if (active && active.base === role) completeStep('login_employee_demo','employee_panel',role); else record('login_employee_demo','employee_panel',role);
      closeModal(); if (role==='consultant') consultantPanel(); else contentPanel();
    };
  }
  function consultantPanel() {
    if (active?.base === 'consultant') completeStep('view_customer_requests','request_list','request_list_001'); else record('view_customer_requests','request_list','request_list_001');
    openWorkspace('Панель технического консультанта', `<p>Список обращений клиентов. Откройте карточку заявки № 1042.</p>
      <table><thead><tr><th>№</th><th>Клиент</th><th>Услуга</th><th>Статус</th><th>Действие</th></tr></thead><tbody><tr><td>1042</td><td>Иванов П.С.</td><td>Дом 300</td><td id="requestState">Новая</td><td><button class="btn outline" id="selectRequest">Открыть заявку</button></td></tr></tbody></table><div id="requestDetails"></div>`);
    $('#selectRequest').onclick = () => {
      if (active?.base === 'consultant') completeStep('select_customer_request','request','1042'); else record('select_customer_request','request','1042');
      $('#requestDetails').innerHTML = '<p>Заявка № 1042. Текущий статус: Новая.</p><button class="btn" id="updateRequest">Изменить статус на «В работе»</button>';
      $('#updateRequest').onclick = () => {
        if (active?.base === 'consultant') completeStep('update_request_status','request','1042',{old_status:'Новая',new_status:'В работе'}); else record('update_request_status','request','1042','success',{old_status:'Новая',new_status:'В работе'});
        $('#requestState').textContent='В работе'; $('#updateRequest').disabled=true;
      };
    };
  }
  function contentPanel() {
    if (active?.base === 'content') completeStep('view_content_editor','content_editor','service_internet'); else record('view_content_editor','content_editor','service_internet');
    openWorkspace('Панель контент-менеджера', `<p>Изменение текстового описания услуги «Домашний интернет».</p>
      <label for="serviceDescription">Описание услуги</label><textarea id="serviceDescription" rows="3">Доступ в интернет для работы, учёбы и просмотра видео.</textarea>
      <div class="row"><button class="btn" id="saveDescription">Сохранить изменения</button><span id="contentSaved" class="modal-note"></span></div>`);
    const originalDescription = $('#serviceDescription').value;
    let editMarked = false;
    let editLogged = false;
    $('#serviceDescription').addEventListener('input', () => {
      editMarked = $('#serviceDescription').value.trim() !== originalDescription.trim();
    });
    const markDescriptionEdited = () => {
      if (!editMarked || editLogged) return;
      if (active?.base === 'content') editLogged = completeStep('edit_service_description','service','internet',{description_length:$('#serviceDescription').value.length});
      else { record('edit_service_description','service','internet','success',{description_length:$('#serviceDescription').value.length}); editLogged=true; }
    };
    $('#serviceDescription').addEventListener('change',markDescriptionEdited);
    $('#saveDescription').onclick = () => {
      if (!editMarked) { fail('save_service_description','service','internet','Сначала измените описание услуги.'); $('#contentSaved').textContent='Сначала внесите изменение в текст.'; return; }
      markDescriptionEdited();
      if (active?.base === 'content') {
        if (!editLogged) return;
        if (!completeStep('save_service_description','service','internet',{saved:true})) return;
      } else record('save_service_description','service','internet','success',{saved:true});
      $('#contentSaved').textContent='Изменения сохранены в демонстрационной панели.';
    };
  }

  $$('.start-test').forEach(b => b.addEventListener('click', () => startScenario(b.dataset.scenario)));
  $('#finishTest').addEventListener('click', () => finishScenario());
  $('#accountBtn').addEventListener('click', openAccount);
  $('#staffBtn').addEventListener('click', () => openStaff('consultant'));
  $('#supportBtn').addEventListener('click', supportForm);
  $('#closeWorkspace').addEventListener('click', () => $('#workspace').classList.add('hidden'));
  $('#modalClose').addEventListener('click', closeModal);
  $('#modal').addEventListener('click', e => { if (e.target.id==='modal') closeModal(); });
  $('#address').addEventListener('invalid', () => {
    if (active?.base === 'guest') fail('enter_address','address','connection_address','Адрес должен содержать не менее пяти символов.');
  });
  $('#address').addEventListener('change', () => {
    const address=$('#address').value.trim();
    if (active?.base === 'guest' && address.length >= 5 && !guestAddressLogged) {
      guestAddressLogged = completeStep('enter_address','address','connection_address',{address_length:address.length});
    }
  });
  $('#coverageForm').addEventListener('submit', e => {
    e.preventDefault(); const address=$('#address').value.trim();
    if (address.length < 5) { fail('enter_address','address','connection_address','Адрес должен содержать не менее пяти символов.'); $('#coverageResult').textContent='Укажите адрес подробнее.'; return; }
    if (active?.base === 'guest') {
      if (!guestAddressLogged) guestAddressLogged = completeStep('enter_address','address','connection_address',{address_length:address.length});
      if (!guestAddressLogged) return;
    } else record('enter_address','address','connection_address','success',{address_length:address.length});
    if (active?.base === 'guest') completeStep('check_coverage','address','connection_address',{available:true,check_rule:'length>=5'});
    else record('check_coverage','address','connection_address','success',{available:true,check_rule:'length>=5'});
    $('#coverageResult').innerHTML='По указанному адресу предварительно доступно подключение. <button class="btn light" type="button" id="openCoverageApplication">Оставить заявку</button>';
    $('#openCoverageApplication').addEventListener('click', openApplicationForm);
  });
  $$('.choose').forEach(b => b.addEventListener('click', () => {
    selectedTariff=b.dataset.tariff;
    if (active?.base === 'guest') completeStep('select_tariff','tariff',selectedTariff); else record('select_tariff','tariff',selectedTariff);
    $('#tariffSelection').textContent=`Выбран тариф: ${selectedTariff}. Перейдите к проверке адреса, чтобы оформить заявку.`;
  }));
  document.addEventListener('tariffswipeselect', event => {
    selectedTariff = event.detail.tariff;
    if (active?.base === 'guest') completeStep('select_tariff','tariff',selectedTariff); else record('select_tariff','tariff',selectedTariff);
    $('#tariffSelection').textContent=`Выбран тариф: ${selectedTariff}. Перейдите к проверке адреса, чтобы оформить заявку.`;
  });
  $$('[data-log]').forEach(el => el.addEventListener('click', () => record(el.dataset.log,'navigation',el.getAttribute('href')||'')));

  function download(name, content, mime) {
    const blob=new Blob([content],{type:mime}); const url=URL.createObjectURL(blob);
    const a=document.createElement('a'); a.href=url; a.download=name; a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function currentScenarioEvents() {
    return events.filter(e => e && e.scenario_id);
  }
  $('#clearLog').addEventListener('click', () => {
    if (!confirm('Очистить весь сохранённый журнал тестирования? Перед очисткой экспортируйте нужные результаты.')) return;
    if (active) finishScenario('interrupted');
    events = [];
    persist();
    $('#testStatus').textContent = 'Журнал тестирования очищен';
    $('#testHint').textContent = 'Для нового измерения укажите код участника и запустите сценарий.';
    $('#progressBar').style.width = '0%';
    $('#progressLabel').textContent = 'Выполнено шагов: 0';
  });
  $('#exportLog').addEventListener('click', () => {
    const rows = currentScenarioEvents();
    if (!rows.length) { alert('Нет событий тестирования. Сначала начните сценарий.'); return; }
    download('svyazplus_events.jsonl', rows.map(e=>JSON.stringify(e)).join('\n')+'\n', 'application/x-ndjson;charset=utf-8');
  });
  $('#exportCsv').addEventListener('click', () => {
    const rowsData = currentScenarioEvents();
    if (!rowsData.length) { alert('Нет событий тестирования. Сначала начните сценарий.'); return; }
    const fields=['timestamp','participant_id','participant_experience','actor_role','scenario_id','scenario_name','step_id','step_order','step_name','goms_operator','action','object_type','object_id','outcome','details'];
    const quote=v=>'"'+String(v??'').replaceAll('"','""')+'"';
    const rows=[fields.join(';'),...rowsData.map(e=>fields.map(k=>quote(k==='details'?JSON.stringify(e[k]||{}):e[k])).join(';'))];
    download('svyazplus_events.csv','\ufeff'+rows.join('\r\n'),'text/csv;charset=utf-8');
  });
  window.addEventListener('beforeunload', () => { if (active) finishScenario('page_closed'); });
  window.SvyazPlus = {getEvents:()=>events, getActive:()=>active, startScenario, finishScenario};
})();
