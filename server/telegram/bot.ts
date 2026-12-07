// AgentDesk Telegram bot (staff only): asks for the ticket one field at a time, then sends the
// ticket as a PNG image or an A4 PDF drawn by the web app's own ticket component.
import { AIRLINES } from '../../src/data/airlines';
import type { AirlineCode, AppMode } from '../../src/types/airline';
import { EMPTY_AGENCY_CONFIG } from '../../src/utils/agencyProfiles';
import { GeminiRawResponse, runSmartQuickFillParseWith } from '../../src/utils/smartParser';
import {
  formatBookingSummary,
  formatQuickFillReport,
  isTicketMode,
  parseAllowedChatIds,
  suggestMode,
  TICKET_MODE_BUTTONS,
} from '../../src/utils/telegramFormat';
import { validateTicketData } from '../../src/utils/ticketValidation';
import {
  answerQuestion,
  chooseMode,
  EDIT_GROUP_LABELS,
  editGroupsFor,
  EditGroup,
  mergeParse,
  modeLabel,
  nextQuestion,
  prefillFromParse,
  showPriceFor,
  skipQuickFill,
  startEdit,
  startWizard,
  WizardQuestion,
  WizardSession,
} from '../../src/utils/telegramWizard';
import { geminiParse } from '../gemini';
import { takeRateLimit } from '../rateLimit';
import { InlineKeyboard, TelegramApi, TelegramError, TgCallbackQuery, TgMessage } from './api';
import { renderTicket } from './render';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_DOC_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);
const SESSION_TTL_MS = 6 * 60 * 60 * 1000;
const DEFAULT_AIRLINE: AirlineCode = 'VNA';
/** Commands that start a new ticket (quick fill first); the extra names are what staff tend to type. */
const NEW_TICKET_COMMANDS = new Set(['/moi', '/nhanh', '/nhapnhanh', '/taophieu', '/new']);
/** Shown in Telegram's "/" menu. */
const BOT_COMMANDS = [
  { command: 'nhanh', description: 'Nhập nhanh: dán tin nhắn hoặc gửi ảnh để tạo phiếu' },
  { command: 'moi', description: 'Tạo phiếu mới' },
  { command: 'xem', description: 'Xem lại phiếu đang làm' },
  { command: 'huy', description: 'Hủy phiếu đang làm' },
  { command: 'help', description: 'Hướng dẫn' },
];
const COMMAND_LIST = BOT_COMMANDS.map((item) => `/${item.command} · ${item.description}`).join('\n');

interface ChatState {
  wizard: WizardSession;
  /** The question currently on screen (its buttons are answered by index). */
  question: WizardQuestion | null;
  /** Quick fill is done (or skipped) and the ticket type menu is on screen. */
  awaitingMode: boolean;
  /** "Dán thêm" was pressed: the next text is read as a message to add, not as an answer. */
  pasteNext: boolean;
  /** Message holding the latest buttons; cleared when the next step is sent. */
  keyboardMessageId?: number;
  updatedAt: number;
}

const HELP_TEXT = [
  'Bot AgentDesk tạo phiếu gửi khách ngay trên Telegram.',
  '',
  '1. Bấm "Tạo phiếu mới" hoặc gõ /moi.',
  '2. Dán tin nhắn Zalo/GDS hoặc gửi ảnh booking để điền sẵn, hoặc bấm "Nhập từng mục".',
  '3. Chọn loại phiếu cần tạo.',
  '4. Bot hỏi lần lượt từng mục còn thiếu. Mục không bắt buộc có nút "Bỏ qua".',
  '   Có thêm tin nhắn hay ảnh CCCD/hộ chiếu? Gửi ảnh hoặc bấm "Dán thêm" ở bất kỳ bước nào để bổ sung.',
  '5. Xem lại rồi bấm "Ảnh PNG" hoặc "PDF A4" để nhận phiếu.',
  '',
  'Mẹo: không cần gõ lệnh, cứ dán tin nhắn booking hoặc gửi ảnh là bot tự tạo phiếu.',
  '',
  'Lệnh:',
  COMMAND_LIST,
].join('\n');

export function startTelegramBot(options: { port: number }): void {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    console.log('Telegram bot: tắt (chưa đặt TELEGRAM_BOT_TOKEN).');
    return;
  }
  const allowed = parseAllowedChatIds(process.env.TELEGRAM_ALLOWED_CHAT_IDS);
  const api = new TelegramApi(token);
  const chats = new Map<number, ChatState>();
  const baseUrl = `http://127.0.0.1:${options.port}`;

  // ---------- sending ----------

  async function send(chatId: number, text: string, keyboard?: InlineKeyboard): Promise<TgMessage> {
    const state = chats.get(chatId);
    if (state?.keyboardMessageId) {
      await api.clearKeyboard(chatId, state.keyboardMessageId).catch(() => undefined);
      state.keyboardMessageId = undefined;
    }
    const message = await api.sendMessage(chatId, text, keyboard);
    if (keyboard && state) state.keyboardMessageId = message.message_id;
    return message;
  }

  function rows(buttons: Array<{ text: string; callback_data: string }>, perRow = 2): InlineKeyboard {
    const out: InlineKeyboard = [];
    for (let i = 0; i < buttons.length; i += perRow) out.push(buttons.slice(i, i + perRow));
    return out;
  }

  async function showModeMenu(chatId: number, prefix = '', suggested?: AppMode): Promise<void> {
    const keyboard = rows(
      TICKET_MODE_BUTTONS.map((item) => ({
        text: item.mode === suggested ? `⭐ ${item.label}` : item.label,
        callback_data: `m:${item.mode}`,
      })),
    );
    keyboard.push([{ text: 'Hủy', callback_data: 'x' }]);
    const ask = suggested ? `Chọn loại phiếu cần tạo (gợi ý: ${modeLabel(suggested)}):` : 'Chọn loại phiếu cần tạo:';
    await send(chatId, `${prefix}${prefix ? '\n\n' : ''}${ask}`, keyboard);
  }

  function newState(chatId: number): ChatState {
    const previous = chats.get(chatId);
    const state: ChatState = {
      wizard: startWizard('confirm', DEFAULT_AIRLINE),
      question: null,
      awaitingMode: false,
      pasteNext: false,
      keyboardMessageId: previous?.keyboardMessageId,
      updatedAt: Date.now(),
    };
    chats.set(chatId, state);
    return state;
  }

  /** A new ticket starts with quick fill; the ticket type is asked once the content is read. */
  async function startNew(chatId: number): Promise<void> {
    newState(chatId);
    await send(
      chatId,
      '📝 Phiếu mới\n\nDán tin nhắn Zalo / mã GDS, hoặc gửi ảnh booking, CCCD, hộ chiếu để bot điền sẵn.\nKhông có sẵn nội dung thì bấm "Nhập từng mục".',
      [[{ text: 'Nhập từng mục', callback_data: 'q' }], [{ text: 'Hủy', callback_data: 'x' }]],
    );
  }

  /** Sends the next question, or the review when nothing is missing. */
  async function step(chatId: number, state: ChatState, prefix = ''): Promise<void> {
    const question = nextQuestion(state.wizard);
    state.question = question;
    if (!question) {
      await showReview(chatId, state, prefix);
      return;
    }
    const keyboard: InlineKeyboard = rows(
      question.buttons.map((button, index) => ({ text: button.label, callback_data: `a:${question.key}:${index}` })),
    );
    keyboard.push([
      { text: '📎 Dán thêm', callback_data: 'paste' },
      { text: 'Hủy phiếu', callback_data: 'x' },
    ]);
    const header = `${EDIT_GROUP_LABELS[question.group]}${question.optional ? ' · không bắt buộc' : ''}`;
    await send(chatId, `${prefix}${prefix ? '\n\n' : ''}[${header}]\n${question.text}`, keyboard);
  }

  async function showReview(chatId: number, state: ChatState, prefix = ''): Promise<void> {
    const { mode, booking } = state.wizard;
    state.wizard = { ...state.wizard, stage: 'review' };
    const problem = validateTicketData(mode, booking.flight, booking.passengers, booking.routeType);
    const text = [
      prefix,
      formatBookingSummary(mode, booking),
      '',
      problem ? `⚠️ Chưa tạo được phiếu: ${problem}. Bấm "Sửa" để bổ sung.` : 'Kiểm tra lại rồi chọn định dạng phiếu.',
    ]
      .filter((line, index) => index > 0 || line)
      .join('\n');
    const keyboard: InlineKeyboard = [
      [
        { text: '🖼 Ảnh PNG', callback_data: 'png' },
        { text: '📄 PDF A4', callback_data: 'pdf' },
      ],
      [
        { text: '✏️ Sửa', callback_data: 'edit' },
        { text: '🔁 Đổi loại phiếu', callback_data: 'chg' },
      ],
      [
        { text: '📎 Dán thêm', callback_data: 'paste' },
        { text: '🗑 Hủy', callback_data: 'x' },
      ],
    ];
    await send(chatId, text, keyboard);
  }

  async function sendTicket(chatId: number, state: ChatState, kind: 'png' | 'pdf'): Promise<void> {
    const { mode, booking } = state.wizard;
    const problem = validateTicketData(mode, booking.flight, booking.passengers, booking.routeType);
    if (problem) {
      await send(chatId, `⚠️ ${problem}.`, [[{ text: '✏️ Sửa', callback_data: 'edit' }]]);
      return;
    }
    await api.sendChatAction(chatId, kind === 'png' ? 'upload_photo' : 'upload_document').catch(() => undefined);
    const file = await renderTicket(
      { mode, booking, agency: EMPTY_AGENCY_CONFIG, showPrice: showPriceFor(mode, booking) },
      kind,
      baseUrl,
    );
    const pnr = booking.flight.pnr.trim().toUpperCase() || 'VE';
    const name = `AgentDesk_${booking.airlineCode}_${pnr}`;
    const caption = `${modeLabel(mode)} · ${AIRLINES[booking.airlineCode].name}${mode === 'quote' ? '' : ` · ${pnr}`}`;
    if (kind === 'pdf') {
      await api.sendFile('document', chatId, file, `${name}.pdf`, 'application/pdf', caption);
      return;
    }
    // One full-size image, sent as a file: as a "photo" Telegram shrinks the long side to 2560px, so a
    // 1380px-wide ticket arrives about 580px wide and the text blurs. A file keeps every pixel.
    await api.sendFile('document', chatId, file, `${name}.png`, 'image/png', `${caption}\nẢnh gốc khổ lớn, không bị nén: mở rồi chuyển tiếp cho khách.`);
  }

  // ---------- input ----------

  async function quickFill(chatId: number, state: ChatState, text: string, image?: { mimeType: string; data: string }) {
    await api.sendChatAction(chatId, 'typing').catch(() => undefined);
    state.pasteNext = false;
    const first = state.wizard.stage === 'quickfill';
    try {
      const result = await runSmartQuickFillParseWith(
        { text, image: image ?? null, fallbackAirline: state.wizard.booking.airlineCode },
        async (request) => {
          const outcome = await geminiParse(request);
          return 'data' in outcome ? { data: outcome.data as GeminiRawResponse } : { error: outcome.error };
        },
      );
      // Later pastes only fill what is still empty (e.g. one passenger's ID card at a time).
      state.wizard = first ? prefillFromParse(state.wizard, result) : mergeParse(state.wizard, result);
      const source = result.source === 'gemini' ? 'AI Gemini' : 'bộ quy tắc ngoại tuyến (AI không phản hồi)';
      if (first) state.awaitingMode = true;
      const header = first
        ? `Đã điền sẵn ${result.filledFieldsCount} trường bằng ${source}.`
        : `Đã đọc thêm ${result.filledFieldsCount} trường bằng ${source}; chỉ điền vào các mục còn trống.`;
      const warning = result.warning ? `⚠️ ${result.warning}` : '';
      if (state.awaitingMode) {
        // Before the type is chosen: show everything read so far and what is still missing.
        const note = [header, warning, '', formatQuickFillReport(state.wizard.booking), '', 'Còn tin nhắn hoặc ảnh khác thì gửi tiếp để bổ sung.']
          .filter((line, index, all) => line || (index > 0 && all[index - 1]))
          .join('\n');
        await showModeMenu(chatId, note, suggestMode(state.wizard.booking));
      } else {
        await step(chatId, state, [header, warning].filter(Boolean).join('\n'));
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Không đọc được nội dung.';
      if (first) {
        await send(chatId, `${message}\nGửi lại nội dung khác hoặc bấm "Nhập từng mục".`, [[{ text: 'Nhập từng mục', callback_data: 'q' }]]);
      } else {
        await send(chatId, `${message}\nGửi lại nội dung khác hoặc quay lại bước đang làm.`, [[{ text: '↩️ Quay lại', callback_data: 'back' }]]);
      }
    }
  }

  async function onMessage(message: TgMessage): Promise<void> {
    const chatId = message.chat.id;
    const text = (message.text ?? message.caption ?? '').trim();
    // Only a short single-line "/word" is a command; a pasted booking that happens to start with "/" is not.
    const firstToken = text.split(/[\s@]/)[0].toLowerCase();
    const command = !text.includes('\n') && /^\/[a-z_]+$/.test(firstToken) ? firstToken : '';

    if (command === '/start' || command === '/help') {
      await send(chatId, HELP_TEXT, [[{ text: '📝 Tạo phiếu mới', callback_data: 'new' }]]);
      return;
    }
    if (NEW_TICKET_COMMANDS.has(command)) {
      await startNew(chatId);
      return;
    }
    if (command === '/huy') {
      chats.delete(chatId);
      await send(chatId, 'Đã hủy phiếu đang làm.', [[{ text: '📝 Tạo phiếu mới', callback_data: 'new' }]]);
      return;
    }
    let state = chats.get(chatId);
    if (command === '/xem') {
      if (state?.awaitingMode) await showModeMenu(chatId, formatQuickFillReport(state.wizard.booking), suggestMode(state.wizard.booking));
      else if (state && state.wizard.stage !== 'quickfill') await showReview(chatId, state);
      else await send(chatId, 'Chưa có phiếu nào đang làm.', [[{ text: '📝 Tạo phiếu mới', callback_data: 'new' }]]);
      return;
    }
    if (command) {
      await send(chatId, `Bot không có lệnh ${command}.\n\n${COMMAND_LIST}\n\nMuốn nhập nhanh thì cứ dán tin nhắn booking hoặc gửi ảnh vào đây.`, [
        [{ text: '📝 Tạo phiếu mới', callback_data: 'new' }],
      ]);
      return;
    }
    if (!state) {
      // Pasting a message or sending a photo with no ticket open starts one and reads it at once.
      if (!text && !message.photo && !message.document) {
        await send(chatId, 'Dán tin nhắn booking, gửi ảnh, hoặc bấm "Tạo phiếu mới" để bắt đầu.', [
          [{ text: '📝 Tạo phiếu mới', callback_data: 'new' }],
        ]);
        return;
      }
      state = newState(chatId);
    }
    state.updatedAt = Date.now();

    const photo = message.photo?.at(-1);
    const imageDoc = message.document && ALLOWED_DOC_MIME.has(message.document.mime_type ?? '') ? message.document : undefined;
    if (photo || imageDoc || message.document) {
      if (!photo && !imageDoc) {
        await send(chatId, 'Chỉ nhận ảnh PNG, JPG hoặc WEBP.');
        return;
      }
      if ((photo?.file_size ?? imageDoc?.file_size ?? 0) > MAX_IMAGE_BYTES) {
        await send(chatId, 'Ảnh quá lớn. Vui lòng gửi ảnh dưới 10MB.');
        return;
      }
      const buffer = await api.downloadFile((photo ?? imageDoc)!.file_id, MAX_IMAGE_BYTES);
      const mimeType = photo ? 'image/jpeg' : imageDoc!.mime_type!;
      await quickFill(chatId, state, text, { mimeType, data: buffer.toString('base64') });
      return;
    }
    if (!text) {
      await send(chatId, 'Bot chỉ đọc được chữ và ảnh (PNG, JPG, WEBP). Hãy dán tin nhắn hoặc gửi ảnh booking, CCCD, hộ chiếu.');
      return;
    }

    // A long or multi-line text in the middle of the questions is a pasted message, not an answer.
    const looksPasted = text.includes('\n') || text.length > 80;
    if (state.wizard.stage === 'quickfill' || state.awaitingMode || state.pasteNext || looksPasted || state.wizard.stage === 'review' || !state.question) {
      await quickFill(chatId, state, text);
      return;
    }
    await answer(chatId, state, state.question.key, text);
  }

  async function answer(chatId: number, state: ChatState, key: string, value: string): Promise<void> {
    const result = answerQuestion(state.wizard, key, value);
    if (result.error) {
      await send(chatId, `⚠️ ${result.error}`);
      return;
    }
    state.wizard = result.session;
    await step(chatId, state);
  }

  async function onCallback(query: TgCallbackQuery): Promise<void> {
    const chatId = query.message?.chat.id;
    const data = query.data ?? '';
    if (chatId === undefined) return;
    const state = chats.get(chatId);
    await api.answerCallback(query.id).catch(() => undefined);

    if (data === 'new') {
      await startNew(chatId);
      return;
    }
    if (data === 'x') {
      chats.delete(chatId);
      await api.sendMessage(chatId, 'Đã hủy phiếu đang làm.', [[{ text: '📝 Tạo phiếu mới', callback_data: 'new' }]]);
      return;
    }
    if (!state) {
      await api.sendMessage(chatId, 'Phiên làm phiếu đã hết hạn. Bấm "Tạo phiếu mới" để làm lại.', [
        [{ text: '📝 Tạo phiếu mới', callback_data: 'new' }],
      ]);
      return;
    }
    state.updatedAt = Date.now();

    if (data.startsWith('m:')) {
      const mode = data.slice(2);
      if (!isTicketMode(mode)) return;
      // Chosen after quick fill, or changed from the review: what was entered is kept.
      const firstChoice = state.awaitingMode;
      state.wizard = chooseMode(state.wizard, mode as AppMode);
      state.awaitingMode = false;
      await step(chatId, state, firstChoice ? `📝 ${modeLabel(mode as AppMode)}` : `Đã đổi sang ${modeLabel(mode as AppMode)}.`);
    } else if (data === 'paste') {
      state.pasteNext = true;
      await send(chatId, '📎 Dán tin nhắn hoặc gửi ảnh (CCCD, hộ chiếu, booking) để bổ sung. Chỉ các mục còn trống được điền.', [
        [{ text: '↩️ Quay lại', callback_data: 'back' }],
      ]);
    } else if (data === 'back') {
      state.pasteNext = false;
      if (state.awaitingMode) await showModeMenu(chatId, '', suggestMode(state.wizard.booking));
      else await step(chatId, state);
    } else if (data === 'chg') {
      await showModeMenu(chatId);
    } else if (data === 'q') {
      state.wizard = skipQuickFill(state.wizard);
      state.awaitingMode = true;
      await showModeMenu(chatId);
    } else if (data.startsWith('a:')) {
      const [, key, indexText] = data.split(':');
      const button = state.question?.key === key ? state.question.buttons[Number(indexText)] : undefined;
      if (!button) {
        await send(chatId, 'Nút này đã cũ. Vui lòng trả lời câu hỏi mới nhất.');
        return;
      }
      await answer(chatId, state, key, button.value);
    } else if (data === 'edit') {
      const groups = editGroupsFor(state.wizard.mode);
      await send(chatId, 'Sửa mục nào?', [
        ...rows(groups.map((group) => ({ text: EDIT_GROUP_LABELS[group], callback_data: `e:${group}` }))),
        [{ text: '↩️ Quay lại xem lại', callback_data: 'review' }],
      ]);
    } else if (data.startsWith('e:')) {
      state.wizard = startEdit(state.wizard, data.slice(2) as EditGroup);
      await step(chatId, state);
    } else if (data === 'review') {
      await showReview(chatId, state);
    } else if (data === 'png' || data === 'pdf') {
      try {
        await sendTicket(chatId, state, data);
      } catch (err) {
        console.error('Telegram bot: render failed:', err instanceof Error ? err.message : err);
        await send(chatId, 'Không tạo được phiếu lúc này. Vui lòng thử lại sau ít phút.', [
          [{ text: 'Thử lại', callback_data: data }],
        ]);
      }
    }
  }

  // ---------- loop ----------

  async function handle(update: { message?: TgMessage; callback_query?: TgCallbackQuery }): Promise<void> {
    const chatId = update.message?.chat.id ?? update.callback_query?.message?.chat.id;
    const userId = update.message?.from?.id ?? update.callback_query?.from.id;
    if (chatId === undefined) return;
    if (!allowed.has(String(chatId))) {
      // Customer data never goes to an unknown chat; show the id so an admin can allow it.
      if (update.callback_query) await api.answerCallback(update.callback_query.id).catch(() => undefined);
      await api.sendMessage(
        chatId,
        `Chat này chưa được cấp quyền dùng bot.\nMã chat: ${chatId}\nNhờ quản trị thêm mã này vào TELEGRAM_ALLOWED_CHAT_IDS rồi khởi động lại server.`,
      );
      return;
    }
    if (!takeRateLimit(`telegram:${userId ?? chatId}`, 40, 60_000)) {
      await api.sendMessage(chatId, 'Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.');
      return;
    }
    if (update.callback_query) await onCallback(update.callback_query);
    else if (update.message) await onMessage(update.message);
  }

  async function poll(): Promise<void> {
    let offset = 0;
    let backoffMs = 1000;
    for (;;) {
      try {
        const updates = await api.getUpdates(offset);
        backoffMs = 1000;
        for (const update of updates) {
          offset = update.update_id + 1;
          // Message contents are customer data: log only that something failed.
          await handle(update).catch((err) => {
            console.error('Telegram bot: update failed:', err instanceof Error ? err.message : err);
          });
        }
      } catch (err) {
        if (err instanceof TelegramError && err.errorCode === 409) {
          console.error('Telegram bot: bot đang có webhook hoặc một tiến trình khác đang nhận tin. Tắt webhook (deleteWebhook) hoặc tiến trình kia rồi khởi động lại.');
        } else if (err instanceof TelegramError && err.errorCode === 401) {
          console.error('Telegram bot: TELEGRAM_BOT_TOKEN không hợp lệ. Bot đã dừng.');
          return;
        } else {
          console.error('Telegram bot: lỗi kết nối:', err instanceof Error ? err.message : err);
        }
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
        backoffMs = Math.min(backoffMs * 2, 60_000);
      }
      // Forget idle sessions.
      const now = Date.now();
      for (const [chatId, state] of chats) if (now - state.updatedAt > SESSION_TTL_MS) chats.delete(chatId);
    }
  }

  if (allowed.size === 0) {
    console.log('Telegram bot: chưa có TELEGRAM_ALLOWED_CHAT_IDS, bot chỉ trả lại mã chat cho người nhắn.');
  }
  // Fills Telegram's "/" menu so staff pick a command instead of guessing one.
  void api.call('setMyCommands', { commands: BOT_COMMANDS }).catch(() => undefined);
  console.log('Telegram bot: đang nhận tin (long polling).');
  void poll();
}
