// Minimal Telegram Bot API client over fetch (no SDK). Only the methods the bot uses.
const API_ROOT = 'https://api.telegram.org';

export interface InlineButton {
  text: string;
  callback_data: string;
}
export type InlineKeyboard = InlineButton[][];

export interface TgMessage {
  message_id: number;
  chat: { id: number; type: string };
  from?: { id: number };
  text?: string;
  caption?: string;
  photo?: Array<{ file_id: string; file_size?: number; width: number; height: number }>;
  document?: { file_id: string; file_name?: string; mime_type?: string; file_size?: number };
}
export interface TgCallbackQuery {
  id: string;
  from: { id: number };
  message?: TgMessage;
  data?: string;
}
export interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  callback_query?: TgCallbackQuery;
}

export class TelegramError extends Error {
  constructor(
    message: string,
    readonly errorCode: number,
  ) {
    super(message);
  }
}

export class TelegramApi {
  constructor(private readonly token: string) {}

  async call<T>(method: string, body: Record<string, unknown> | FormData, signal?: AbortSignal): Promise<T> {
    const isForm = body instanceof FormData;
    const response = await fetch(`${API_ROOT}/bot${this.token}/${method}`, {
      method: 'POST',
      headers: isForm ? undefined : { 'Content-Type': 'application/json' },
      body: isForm ? body : JSON.stringify(body),
      signal,
    });
    const payload = (await response.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string; error_code?: number };
    if (!payload.ok) throw new TelegramError(payload.description || `HTTP ${response.status}`, payload.error_code ?? response.status);
    return payload.result as T;
  }

  getUpdates(offset: number, signal?: AbortSignal): Promise<TgUpdate[]> {
    return this.call('getUpdates', { offset, timeout: 50, allowed_updates: ['message', 'callback_query'] }, signal);
  }

  sendMessage(chatId: number, text: string, keyboard?: InlineKeyboard): Promise<TgMessage> {
    return this.call('sendMessage', {
      chat_id: chatId,
      text,
      reply_markup: keyboard ? { inline_keyboard: keyboard } : undefined,
      link_preview_options: { is_disabled: true },
    });
  }

  answerCallback(id: string, text?: string): Promise<boolean> {
    return this.call('answerCallbackQuery', { callback_query_id: id, text });
  }

  /** Removes the buttons from an old question so it cannot be pressed twice. */
  clearKeyboard(chatId: number, messageId: number): Promise<unknown> {
    return this.call('editMessageReplyMarkup', { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [] } });
  }

  sendChatAction(chatId: number, action: 'typing' | 'upload_photo' | 'upload_document'): Promise<boolean> {
    return this.call('sendChatAction', { chat_id: chatId, action });
  }

  sendFile(kind: 'photo' | 'document', chatId: number, file: Buffer, fileName: string, mime: string, caption: string): Promise<TgMessage> {
    const form = new FormData();
    form.set('chat_id', String(chatId));
    form.set('caption', caption);
    form.set(kind, new Blob([new Uint8Array(file)], { type: mime }), fileName);
    return this.call(kind === 'photo' ? 'sendPhoto' : 'sendDocument', form);
  }

  /** Downloads a file the user sent; refuses anything over maxBytes before fetching it. */
  async downloadFile(fileId: string, maxBytes: number): Promise<Buffer> {
    const info = await this.call<{ file_path?: string; file_size?: number }>('getFile', { file_id: fileId });
    if (!info.file_path) throw new Error('Không tải được tệp từ Telegram.');
    if ((info.file_size ?? 0) > maxBytes) throw new Error('Ảnh quá lớn. Vui lòng gửi ảnh dưới 10MB.');
    const response = await fetch(`${API_ROOT}/file/bot${this.token}/${info.file_path}`);
    if (!response.ok) throw new Error('Không tải được tệp từ Telegram.');
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > maxBytes) throw new Error('Ảnh quá lớn. Vui lòng gửi ảnh dưới 10MB.');
    return buffer;
  }
}
