import { Router } from "express";
import { ctrlWrapper } from "../../utils/ctrlWrapper";
import {
  getKittenByIdClientController,
  getKittenBySlugClientController,
  getKittensClientController,
  getParentByIdClientController,
  getParentBySlugClientController,
  getParentsClientController,
} from "../../controllers/clientController/catsClientController";
import { isValidId } from "../../middlewares/isValidId";

export const catsClientRoutes = Router();

catsClientRoutes.get("/kittens", ctrlWrapper(getKittensClientController));
catsClientRoutes.get("/parents", ctrlWrapper(getParentsClientController));

// Слаг — основной адрес страницы на клиенте; чтение по id оставлено для админки
catsClientRoutes.get(
  "/kitten/slug/:slug",
  ctrlWrapper(getKittenBySlugClientController),
);
catsClientRoutes.get(
  "/parent/slug/:slug",
  ctrlWrapper(getParentBySlugClientController),
);

catsClientRoutes.get(
  "/kitten/:id",
  isValidId,
  ctrlWrapper(getKittenByIdClientController),
);
catsClientRoutes.get(
  "/parent/:id",
  isValidId,
  ctrlWrapper(getParentByIdClientController),
);
