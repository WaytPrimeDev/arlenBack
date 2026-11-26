import { Router } from "express";

import { ctrlWrapper } from "../../utils/ctrlWrapper";
import {
  getBreedFamiliesClientController,
  getBreedKittensClientController,
  getBreedPageClientController,
  getBreedParentsClientController,
  getBreedsListClientController,
} from "../../controllers/clientController/breedClientController";

export const breedClientRoutes = Router();

// Породы, у которых есть котёнок с семьёй — для меню и карточек на главной.
// Порода без таких котят не попадает ни в список, ни на свою страницу
breedClientRoutes.get("/", ctrlWrapper(getBreedsListClientController));

// Страница породы: сама порода + первая страница её котят
breedClientRoutes.get("/:slug", ctrlWrapper(getBreedPageClientController));

// Отдельные списки той же породы, с пагинацией
breedClientRoutes.get(
  "/:slug/kittens",
  ctrlWrapper(getBreedKittensClientController),
);
breedClientRoutes.get(
  "/:slug/parents",
  ctrlWrapper(getBreedParentsClientController),
);
breedClientRoutes.get(
  "/:slug/families",
  ctrlWrapper(getBreedFamiliesClientController),
);
