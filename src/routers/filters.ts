import { auth } from "../middlewares/auth";
import {
  createBreedController,
  createColorController,
  deleteBreedController,
  deleteColorController,
  getBreedController,
  getColorController,
  updateBreedController,
  updateColorController,
} from "../controllers/filterController";
import { ctrlWrapper } from "../utils/ctrlWrapper";
import { Router } from "express";
import { upload } from "../middlewares/multer";
import { isValidId } from "../middlewares/isValidId";

export const filterRoute = Router();

filterRoute.get("/colors", auth, ctrlWrapper(getColorController));
filterRoute.post("/color", auth, ctrlWrapper(createColorController));
filterRoute.patch(
  "/color/:id",
  auth,
  isValidId,
  ctrlWrapper(updateColorController),
);
filterRoute.delete(
  "/color/:id",
  auth,
  isValidId,
  ctrlWrapper(deleteColorController),
);

filterRoute.get("/breeds", auth, ctrlWrapper(getBreedController));
// Порода создаётся multipart-запросом: name + ровно одно фото в поле "image"
filterRoute.post(
  "/breed",
  auth,
  upload.single("image"),
  ctrlWrapper(createBreedController),
);
// Фото в PATCH необязательное: без файла правятся только названия
filterRoute.patch(
  "/breed/:id",
  auth,
  isValidId,
  upload.single("image"),
  ctrlWrapper(updateBreedController),
);
filterRoute.delete(
  "/breed/:id",
  auth,
  isValidId,
  ctrlWrapper(deleteBreedController),
);
