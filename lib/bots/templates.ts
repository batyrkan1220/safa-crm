import type { Graph, Hours, Trigger } from './engine';

export interface BotTemplate {
  key: string;
  title: string;
  desc: string;
  icon: string;
  graph: Graph;
  triggers: Trigger[];
  hours?: Hours;
}

/** «Создать бота» терезесіндегі дайын үлгілер (amoCRM «Типовые шаблоны» сияқты) */
export const TEMPLATES: BotTemplate[] = [
  {
    key: 'empty',
    title: 'Новый бот',
    desc: 'Пустой бот — соберите сценарий сами',
    icon: '＋',
    graph: { start: null, steps: {}, pos: {} },
    triggers: [],
  },
  {
    key: 'welcome',
    title: 'Приветственный бот',
    desc: 'Здоровается с новым клиентом и предлагает выбрать тему кнопками',
    icon: '👋',
    triggers: [{ id: 't1', type: 'conversation_created' }],
    graph: {
      start: 'm1',
      steps: {
        m1: {
          id: 'm1', type: 'message',
          text: 'Здравствуйте, {{contact.name}}! 👋\nСпасибо за обращение. Выберите, пожалуйста, что вас интересует:',
          buttons: [
            { id: 'b1', text: 'Узнать цену', next: 'm2' },
            { id: 'b2', text: 'Консультация', next: 'm3' },
          ],
          other: 'i1',
          noReply: { sec: 1800, next: 'i1' },
        },
        m2: { id: 'm2', type: 'message', text: 'Отлично! Менеджер пришлёт цены в течение нескольких минут.', next: 'a1' },
        m3: { id: 'm3', type: 'message', text: 'Хорошо! Менеджер свяжется с вами для консультации.', next: 'a1' },
        a1: { id: 'a1', type: 'action', action: 'add_tag', params: { tag: 'Бот: выбрал тему' }, next: 'i1' },
        i1: { id: 'i1', type: 'internal', to: 'responsible', text: 'Клиент ответил боту: {{reply}}. Подключитесь к диалогу.', next: null },
      },
      pos: { m1: { x: 420, y: 60 }, m2: { x: 860, y: 20 }, m3: { x: 860, y: 230 }, a1: { x: 1280, y: 120 }, i1: { x: 1700, y: 160 } },
    },
  },
  {
    key: 'offhours',
    title: 'Нерабочее время',
    desc: 'Отвечает клиентам, которые пишут ночью или в выходные',
    icon: '🌙',
    triggers: [{ id: 't1', type: 'first_message_of_day' }],
    hours: { mode: 'custom', days: [1, 2, 3, 4, 5, 6, 7], from: '20:00', to: '09:00' },
    graph: {
      start: 'm1',
      steps: {
        m1: { id: 'm1', type: 'message', text: 'Здравствуйте! Сейчас мы не работаем 🌙\nОтветим вам утром с 9:00. Оставьте, пожалуйста, ваш вопрос.', next: null },
      },
      pos: { m1: { x: 420, y: 80 } },
    },
  },
  {
    key: 'followup',
    title: 'Дожим (нет ответа)',
    desc: 'Если клиент не ответил — напоминает через время и сообщает менеджеру',
    icon: '⏰',
    triggers: [],
    graph: {
      start: 'm1',
      steps: {
        m1: { id: 'm1', type: 'message', text: '{{contact.name}}, вы ещё рассматриваете наше предложение? Ответьте, пожалуйста 🙏', noReply: { sec: 86400, next: 'm2' }, other: 'i1' },
        m2: { id: 'm2', type: 'message', text: 'Напоминаем о себе 😊 Если остались вопросы — напишите, мы на связи.', noReply: { sec: 86400, next: 'i2' }, other: 'i1' },
        i1: { id: 'i1', type: 'internal', to: 'responsible', text: 'Клиент ответил на дожим: {{reply}}', next: null },
        i2: { id: 'i2', type: 'internal', to: 'responsible', text: 'Клиент не отвечает 2 дня', next: null },
      },
      pos: { m1: { x: 420, y: 60 }, m2: { x: 860, y: 200 }, i1: { x: 1300, y: 20 }, i2: { x: 1300, y: 300 } },
    },
  },
  {
    key: 'phone',
    title: 'Сбор телефона',
    desc: 'Просит номер телефона, проверяет его и сохраняет в контакт',
    icon: '📞',
    triggers: [],
    graph: {
      start: 'm1',
      steps: {
        m1: { id: 'm1', type: 'message', text: 'Оставьте, пожалуйста, ваш номер телефона для связи 📞', other: 'v1', noReply: { sec: 3600, next: null } },
        v1: { id: 'v1', type: 'validator', kind: 'phone', params: { field: 'contact.phone' }, next: 'm2', invalid: 'm3' },
        m2: { id: 'm2', type: 'message', text: 'Спасибо! Менеджер скоро позвонит.', next: null },
        m3: { id: 'm3', type: 'message', text: 'Похоже, номер указан неверно. Напишите в формате +7 7XX XXX XX XX', other: 'v1', noReply: { sec: 3600, next: null } },
      },
      pos: { m1: { x: 420, y: 60 }, v1: { x: 860, y: 80 }, m2: { x: 1280, y: 20 }, m3: { x: 1280, y: 220 } },
    },
  },
];
