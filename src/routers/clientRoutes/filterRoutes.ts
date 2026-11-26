import { Router } from "express";
import { ctrlWrapper } from "../../utils/ctrlWrapper";
import {
  getAllBreedsClientController,
  getBreedBySlugClientController,
  getBreedsClientController,
  getColorsClientController,
} from "../../controllers/clientController/filterClientController";

export const filterClientRoutes = Router();

// Цвета, которые есть у котят с семьёй
filterClientRoutes.get("/colors", ctrlWrapper(getColorsClientController));
// Породы, у которых есть котята с семьёй — для списка фильтров
filterClientRoutes.get("/breeds", ctrlWrapper(getBreedsClientController));
// Тот же список: породы без котят с семьёй клиенту не отдаются вообще,
// роут оставлен ради совместимости с собранным фронтом
filterClientRoutes.get(
  "/breeds/all",
  ctrlWrapper(getAllBreedsClientController),
);
// Одна порода по слагу из URL
filterClientRoutes.get(
  "/breed/:slug",
  ctrlWrapper(getBreedBySlugClientController),
);
