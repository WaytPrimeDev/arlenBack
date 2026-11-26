import createHttpError from "http-errors";

import { bot } from "../bot/telegramBot";
import { TelegramPostModel } from "../db/model/bot/TelegramPostModel";

// Сообщения уже нет в канале (удалили руками) — цель достигнута, чистим базу
export const isMessageGoneError = (error: unknown) =>
  error instanceof Error &&
  /message to delete not found|message to edit not found|message identifier is not specified/i.test(
    error.message,
  );

/**
 * Удаление в Telegram с понятной для админки ошибкой.
 * Бот не может удалить чужое или слишком старое сообщение — это не наш сбой,
 * поэтому отдаём 409 с текстом Telegram, а не 500.
 */
export const deleteTelegramMessages = async (
  chatId: string,
  ids: number[],
) => {
  if (ids.length === 0) return;

  try {
    // deleteMessages удаляет пачку за один запрос (до 100 за раз)
    await bot.telegram.deleteMessages(chatId, ids);
  } catch (error) {
    if (isMessageGoneError(error)) return;
    if (error instanceof Error && /can't be deleted/i.test(error.message)) {
      throw createHttpError(
        409,
        `Telegram не даёт удалить сообщение: ${error.message}`,
      );
    }
    throw error;
  }
};

export interface PurgeTelegramPostResult {
  /** Был ли вообще пост у этого котёнка */
  existed: boolean;
  /** Пост опубликован до появления messageIds: знаем только первое сообщение */
  partial: boolean;
  /** Telegram отказал, но запись всё равно убрали (только при force) */
  telegramFailed: boolean;
}

/**
 * Снимает пост котёнка: все сообщения альбома, объявление-ответ и запись в базе.
 * Используется и роутом удаления поста, и удалением самого котёнка — чтобы
 * в канале не оставалось объявлений о котёнке, которого больше нет, а в базе
 * постов — записей с ссылкой в никуда.
 *
 * force нужен удалению котёнка: если Telegram отказал (нет прав, сообщение
 * слишком старое), котёнок всё равно должен удаляться, иначе запись в базе
 * становится неудаляемой из-за внешнего сервиса. Отказ возвращается флагом,
 * чтобы админка показала предупреждение.
 */
export const purgeTelegramPostForKitten = async (
  kittenId: string,
  options: { force?: boolean } = {},
): Promise<PurgeTelegramPostResult> => {
  const post = await TelegramPostModel.findOne({ kittenId });

  if (!post) {
    return { existed: false, partial: false, telegramFailed: false };
  }

  const ids =
    post.messageIds.length > 0 ? [...post.messageIds] : [post.messageId];
  const partial = post.messageIds.length === 0;

  if (post.announcementMessageId) {
    ids.push(post.announcementMessageId);
  }

  let telegramFailed = false;
  try {
    await deleteTelegramMessages(post.chatId, ids);
  } catch (error) {
    if (!options.force) throw error;
    telegramFailed = true;
    console.warn(
      `Telegram не дал удалить пост котёнка ${kittenId}, запись всё равно убрана`,
      error,
    );
  }

  await post.deleteOne();

  return { existed: true, partial, telegramFailed };
};
