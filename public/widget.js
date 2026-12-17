/* SAFA CRM — сайтқа арналған онлайн-чат виджеті.
   Қосу: <script src="https://ВАШ-ДОМЕН/widget.js" data-channel="ID" data-key="PUBLIC_KEY" defer></script> */
(function () {
  var s = document.currentScript;
  var base = new URL(s.src).origin;
  var ch = s.getAttribute('data-channel');
  var key = s.getAttribute('data-key');
  var title = s.getAttribute('data-title') || 'Напишите нам';
  var chatId = localStorage.getItem('safa_chat_id') || ('web-' + Math.random().toString(36).slice(2));
  localStorage.setItem('safa_chat_id', chatId);
  var last = localStorage.getItem('safa_chat_last') || '1970-01-01';
  var css = '#safa-btn{position:fixed;right:20px;bottom:20px;width:56px;height:56px;border-radius:50%;background:#4c8bf7;color:#fff;font-size:26px;border:0;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.25);z-index:99999}' +
    '#safa-box{position:fixed;right:20px;bottom:86px;width:320px;height:440px;background:#fff;border-radius:10px;box-shadow:0 8px 30px rgba(0,0,0,.25);display:none;flex-direction:column;font:14px Arial;z-index:99999;overflow:hidden}' +
    '#safa-box header{background:#1c3549;color:#fff;padding:12px;font-weight:bold}#safa-msgs{flex:1;overflow:auto;padding:10px;background:#f5f5f5}' +
    '.safa-m{max-width:80%;margin:4px 0;padding:6px 10px;border-radius:8px;white-space:pre-wrap}.safa-in{background:#fff;border:1px solid #ddd}.safa-out{background:#4c8bf7;color:#fff;margin-left:auto}' +
    '#safa-form{display:flex;border-top:1px solid #ddd}#safa-form input{flex:1;border:0;padding:10px;outline:0}#safa-form button{border:0;background:#4c8bf7;color:#fff;padding:0 14px;cursor:pointer}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  var btn = document.createElement('button'); btn.id = 'safa-btn'; btn.textContent = '💬';
  var box = document.createElement('div'); box.id = 'safa-box';
  box.innerHTML = '<header>' + title + '</header><div id="safa-msgs"></div><form id="safa-form"><input placeholder="Сообщение..." /><button>➤</button></form>';
  document.body.appendChild(btn); document.body.appendChild(box);
  var msgs = box.querySelector('#safa-msgs');
  function add(text, mine) { var d = document.createElement('div'); d.className = 'safa-m ' + (mine ? 'safa-out' : 'safa-in'); d.textContent = text; msgs.appendChild(d); msgs.scrollTop = 1e9; }
  btn.onclick = function () { box.style.display = box.style.display === 'flex' ? 'none' : 'flex'; };
  box.querySelector('#safa-form').onsubmit = function (e) {
    e.preventDefault(); var i = this.querySelector('input'); var t = i.value.trim(); if (!t) return; i.value = ''; add(t, true);
    var name = localStorage.getItem('safa_name'); var phone = localStorage.getItem('safa_phone');
    if (!phone) { phone = prompt('Ваш телефон для связи') || ''; localStorage.setItem('safa_phone', phone); }
    fetch(base + '/api/webhooks/chat/' + ch, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: key, chat_id: chatId, text: t, name: name || phone, phone: phone }) });
  };
  setInterval(function () {
    fetch(base + '/api/webhooks/chat/' + ch + '?key=' + key + '&chat_id=' + chatId + '&after=' + encodeURIComponent(last)).then(function (r) { return r.json(); }).then(function (j) {
      (j.messages || []).forEach(function (m) { if (m.direction === 'out') add(m.body, false); last = m.created_at; });
      localStorage.setItem('safa_chat_last', last);
    }).catch(function () {});
  }, 5000);
})();
