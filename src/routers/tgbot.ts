import {
  announceKittenPost,
  deleteKittenAnnouncement,
  deleteKittenPost,
  editKittenPost,
  getKittenPost,
  publishKittenToTelegram,
} from "../controllers/telegramController";
import { isValidId } from "../middlewares/isValidId";
import { auth } from "../middlewares/auth";
import { ctrlWrapper } from "../utils/ctrlWrapper";
import { Router } from "express";

export const tgRoute = Router();

// Состояние поста для форм правки в админке
tgRoute.get("/:id", auth, isValidId, ctrlWrapper(getKittenPost));

// isValidId нужен и здесь: без него findById с мусором вместо id падает
// CastError'ом, и клиент получает 500 вместо 400
tgRoute.post("/:id", auth, isValidId, ctrlWrapper(publishKittenToTelegram));
tgRoute.post(
  "/:id/announce",
  auth,
  isValidId,
  ctrlWrapper(announceKittenPost),
);

// Правка подписи поста. Объявление правится тем же обработчиком, что и
// создаёт его: повторный вызов перезаписывает текст, новых сообщений не будет
tgRoute.patch("/:id", auth, isValidId, ctrlWrapper(editKittenPost));
tgRoute.patch(
  "/:id/announce",
  auth,
  isValidId,
  ctrlWrapper(announceKittenPost),
);

// Удаление поста целиком (альбом + объявление-ответ) и отдельно объявления
tgRoute.delete("/:id", auth, isValidId, ctrlWrapper(deleteKittenPost));
tgRoute.delete(
  "/:id/announce",
  auth,
  isValidId,
  ctrlWrapper(deleteKittenAnnouncement),
);
