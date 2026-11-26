import { Request, Response } from "express";

import { env } from "../utils/env";
import { KittenModel } from "../db/model/cats/KittenModel";
import { TelegramPostModel } from "../db/model/bot/TelegramPostModel";
import { bot } from "../bot/telegramBot";
import createHttpError from "http-errors";
import { z } from "zod";
import { toJpegUrl } from "../utils/uploadToCloudinary";
import {
  htmlVisibleLength,
  sanitizeTelegramHtml,
} from "../utils/telegramHtml";

import {
  deleteTelegramMessages,
  isMessageGoneError,
  purgeTelegramPostForKitten,
} from "../services/telegramPostServices";
import {
  ANNOUNCEMENT_SEPARATOR,
  TELEGRAM_CAPTION_LIMIT,
  announceKittenSchema,
  publishKittenSchema,
} from "../validation/telegramSchemas";

export const publishKittenToTelegram = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { id } = req.params;
  const chatId = env.TELEGRAM_CHANNEL_ID;

  if (!chatId) {
    throw createHttpError(500, "Не настроен ID Telegram чата/канала");
  }

  // Текст поста приходит от клиента готовым — бэкенд его не собирает
  const parsed = publishKittenSchema.safeParse(req.body);
  if (!parsed.success) {
    throw createHttpError(400, z.prettifyError(parsed.error));
  }
  // Клиент присылает готовый HTML-шаблон поста: оставляем теги, которые
  // Telegram понимает, остальное экранируем, чтобы отправка не упала
  const sanitizedText = sanitizeTelegramHtml(parsed.data.text);

  const kitten = await KittenModel.findById(id);
  if (!kitten) throw createHttpError(404, "Котенок не найден");

  assertCaptionFits(sanitizedText);

  const existingPost = await TelegramPostModel.findOne({ kittenId: id });
  if (existingPost) throw createHttpError(400, "Уже опубликовано");

  // 1. Ограничение Telegram: максимум 10 фото в одном альбоме (Media Group)
  const imagesToSend = kitten.images.slice(0, 10);

  // 2. Формируем массив для отправки
  const mediaGroup = imagesToSend.map((img, index) => {
    const mediaItem: any = {
      type: "photo",
      // Telegram по URL надёжно принимает только JPEG/PNG, а в Cloudinary
      // исходник лежит в WebP
      media: toJpegUrl(img.full),
    };

    // 3. Добавляем текст только к ПЕРВОЙ фотографии в альбоме
    if (index === 0) {
      mediaItem.caption = sanitizedText;
      mediaItem.parse_mode = "HTML";
    }

    return mediaItem;
  });

  // 4. Отправляем альбом через sendMediaGroup.
  // Если Telegram отказал, в сообщение подставляем, каким ботом и в какой чат
  // шла отправка: иначе "Forbidden: bot is not a member" ничего не объясняет
  let sentMessages;
  try {
    sentMessages = await bot.telegram.sendMediaGroup(chatId, mediaGroup);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    let botName = "неизвестен";
    try {
      const me = await bot.telegram.getMe();
      botName = `@${me.username} (id ${me.id})`;
    } catch {
      botName = "токен недействителен";
    }
    throw createHttpError(
      502,
      `Telegram отклонил публикацию: ${reason}. Бот: ${botName}, чат: ${chatId}`,
    );
  }

  // В отличие от sendPhoto, sendMediaGroup возвращает МАССИВ сообщений.
  // Нам нужен ID первого сообщения, к которому привязан текст.
  const mainMessageId = sentMessages[0].message_id;

  // 5. Формируем универсальную ссылку на пост
  let postUrl = "";
  if (chatId.startsWith("-100")) {
    postUrl = `https://t.me/c/${chatId.replace("-100", "")}/${mainMessageId}`;
  } else if (chatId.startsWith("@")) {
    postUrl = `https://t.me/${chatId.replace("@", "")}/${mainMessageId}`;
  } else {
    postUrl = `https://t.me/telegram`; // Заглушка, если бот пишет в личку
  }

  // 6. Сохраняем в базу
  await TelegramPostModel.create({
    kittenId: id,
    messageId: mainMessageId,
    messageIds: sentMessages.map((message) => message.message_id),
    chatId: sentMessages[0].chat.id.toString(),
    caption: sanitizedText,
    postUrl: postUrl,
  });

  res.json({ success: true, message: "Опубликовано", postUrl });
};

/**
 * Схема мерит длину того, что прислал клиент, а строку с видео дописываем мы —
 * значит лимит надо перепроверить после неё, иначе Telegram отклонит отправку.
 */
const assertCaptionFits = (caption: string) => {
  const length = htmlVisibleLength(caption);
  if (length > TELEGRAM_CAPTION_LIMIT) {
    throw createHttpError(
      400,
      `Текст поста со ссылкой на видео не влезает в ${TELEGRAM_CAPTION_LIMIT} символов: ${length}`,
    );
  }
};

// Telegram отвечает ошибкой, если новый текст совпал с текущим. Для нас это
// не сбой: пост уже в нужном виде.
const isNotModifiedError = (error: unknown) =>
  error instanceof Error && error.message.includes("message is not modified");


/**
 * Объявление поверх уже опубликованного поста:
 * 1. текст встаёт в самый верх подписи альбома, исходная подпись остаётся ниже;
 * 2. тот же текст уходит отдельным сообщением-ответом на этот пост.
 * Повторный вызов правит и подпись, и прошлое сообщение-ответ — новых сообщений
 * в канале не появляется.
 */
export const announceKittenPost = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { id } = req.params;

  const parsed = announceKittenSchema.safeParse(req.body);
  if (!parsed.success) {
    throw createHttpError(400, z.prettifyError(parsed.error));
  }
  const { status } = parsed.data;
  const text = sanitizeTelegramHtml(parsed.data.text);

  const post = await TelegramPostModel.findOne({ kittenId: id });
  if (!post) throw createHttpError(404, "Пост не найден, сначала опубликуйте");

  const { chatId, messageId, caption } = post;

  // Посты, опубликованные до появления поля caption, собрать заново нельзя
  if (!caption) {
    throw createHttpError(409, "У поста не сохранена подпись, переопубликуйте");
  }

  const fullCaption = `${text}${ANNOUNCEMENT_SEPARATOR}${caption}`;
  // Лимит Telegram считает по видимым символам, теги разметки в него не входят
  const fullCaptionLength = htmlVisibleLength(fullCaption);
  if (fullCaptionLength > TELEGRAM_CAPTION_LIMIT) {
    throw createHttpError(
      400,
      `Объявление с подписью поста не влезает в ${TELEGRAM_CAPTION_LIMIT} символов: ${fullCaptionLength}`,
    );
  }

  // Статус пишем до отправки в Telegram: если Telegram упадёт, клиент повторит
  // запрос, а повтор с тем же статусом ничего не меняет
  let statusUpdated = false;
  if (status) {
    const kitten = await KittenModel.findById(id);
    if (!kitten) throw createHttpError(404, "Котенок не найден");

    if (kitten.status !== status) {
      kitten.status = status;
      await kitten.save();
      statusUpdated = true;
    }
  }

  // 1. Новый текст сверху, исходная подпись — без изменений под ним
  try {
    await bot.telegram.editMessageCaption(
      chatId,
      messageId,
      undefined,
      fullCaption,
      { parse_mode: "HTML" },
    );
  } catch (error) {
    if (!isNotModifiedError(error)) throw error;
  }

  // 2. Сообщение-ответ: правим существующее либо отправляем первое
  if (post.announcementMessageId) {
    try {
      await bot.telegram.editMessageText(
        chatId,
        post.announcementMessageId,
        undefined,
        text,
        // Превью отключаем: ссылка на Instagram иначе тянет под пост карточку профиля
        { parse_mode: "HTML", link_preview_options: { is_disabled: true } },
      );
    } catch (error) {
      if (!isNotModifiedError(error)) throw error;
    }
  } else {
    const sent = await bot.telegram.sendMessage(chatId, text, {
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      reply_parameters: { message_id: messageId },
    });

    post.announcementMessageId = sent.message_id;
  }

  // Текст объявления пишем отдельным полем: caption поста не трогаем
  post.announcement = text;
  await post.save();

  res.json({
    success: true,
    message: "Объявление обновлено",
    postUrl: post.postUrl,
    announcementMessageId: post.announcementMessageId,
    statusUpdated,
  });
};


/**
 * Удаление всего поста котёнка: альбом целиком и объявление-ответ к нему.
 * Запись из базы убираем только после Telegram — иначе при сбое пост остался бы
 * в канале, а админка считала бы котёнка неопубликованным и дала бы
 * опубликовать второй раз.
 */
export const deleteKittenPost = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { id } = req.params as { id: string };

  const result = await purgeTelegramPostForKitten(id);
  if (!result.existed) throw createHttpError(404, "Пост не найден");

  res.json({
    success: true,
    message: result.partial
      ? "Пост удалён, но у него сохранено только первое сообщение альбома: остальные фото проверьте в канале"
      : "Пост удалён",
    partial: result.partial,
  });
};

/**
 * Удаление только объявления: сообщение-ответ убираем, а подпись поста
 * возвращаем к исходной — объявление дописывалось к ней сверху.
 * Сам пост остаётся в канале, запись в базе тоже: с неё снимаются только
 * поля объявления.
 */
export const deleteKittenAnnouncement = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { id } = req.params;

  const post = await TelegramPostModel.findOne({ kittenId: id });
  if (!post) throw createHttpError(404, "Пост не найден");

  if (!post.announcement && !post.announcementMessageId) {
    throw createHttpError(404, "У поста нет объявления");
  }

  // 1. Убираем сообщение-ответ
  if (post.announcementMessageId) {
    await deleteTelegramMessages(post.chatId, [post.announcementMessageId]);
  }

  // 2. Возвращаем подпись альбома в исходный вид
  if (post.caption) {
    try {
      await bot.telegram.editMessageCaption(
        post.chatId,
        post.messageId,
        undefined,
        post.caption,
        { parse_mode: "HTML" },
      );
    } catch (error) {
      if (!isNotModifiedError(error) && !isMessageGoneError(error)) throw error;
    }
  }

  // 3. Чистим поля объявления. Статус котёнка не откатываем: прежнее значение
  //    нигде не сохранено, его админка меняет отдельным запросом
  post.announcement = null;
  post.announcementMessageId = null;
  await post.save();

  res.json({
    success: true,
    message: "Объявление удалено",
    postUrl: post.postUrl,
  });
};

/**
 * Правка подписи основного поста.
 * Текст объявления, если он есть, остаётся сверху: в Telegram подпись одна,
 * и объявление живёт в ней же — иначе правка поста стирала бы объявление.
 * Фотографии альбома этим роутом не меняются: Telegram не даёт
 * переcобрать медиа-группу, для другого набора фото нужно удалить и
 * опубликовать пост заново.
 */
export const editKittenPost = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { id } = req.params;

  const parsed = publishKittenSchema.safeParse(req.body);
  if (!parsed.success) {
    throw createHttpError(400, z.prettifyError(parsed.error));
  }
  const kitten = await KittenModel.findById(id);
  if (!kitten) throw createHttpError(404, "Котенок не найден");

  const caption = sanitizeTelegramHtml(parsed.data.text);

  const post = await TelegramPostModel.findOne({ kittenId: id });
  if (!post) throw createHttpError(404, "Пост не найден, сначала опубликуйте");

  const fullCaption = post.announcement
    ? `${post.announcement}${ANNOUNCEMENT_SEPARATOR}${caption}`
    : caption;

  // Лимит Telegram считается по видимым символам: объявление входит в ту же подпись
  const fullCaptionLength = htmlVisibleLength(fullCaption);
  if (fullCaptionLength > TELEGRAM_CAPTION_LIMIT) {
    throw createHttpError(
      400,
      `Текст поста вместе с объявлением не влезает в ${TELEGRAM_CAPTION_LIMIT} символов: ${fullCaptionLength}`,
    );
  }

  try {
    await bot.telegram.editMessageCaption(
      post.chatId,
      post.messageId,
      undefined,
      fullCaption,
      { parse_mode: "HTML" },
    );
  } catch (error) {
    if (!isNotModifiedError(error)) throw error;
  }

  // В базе держим подпись без объявления — из неё собирается fullCaption
  post.caption = caption;
  await post.save();

  res.json({
    success: true,
    message: "Пост обновлён",
    postUrl: post.postUrl,
  });
};

/**
 * Текущее состояние поста — чтобы админка предзаполнила формы правки
 * тем, что реально ушло в канал, а не угадывала текст заново.
 */
export const getKittenPost = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { id } = req.params;

  const post = await TelegramPostModel.findOne({ kittenId: id }).lean();
  if (!post) throw createHttpError(404, "Пост не найден");

  res.json({
    status: 200,
    data: {
      kittenId: post.kittenId,
      postUrl: post.postUrl,
      // Подпись поста без объявления — её и показываем в форме правки
      caption: post.caption,
      announcement: post.announcement,
      hasAnnouncement: Boolean(post.announcement),
      publishedAt: post.createdAt,
    },
  });
};
