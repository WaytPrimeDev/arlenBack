import {
  getBreedBySlugClientService,
  getAllBreedsClientService,
} from "./filterClientServices";
import {
  getKittensClientService,
  getParentClientService,
} from "./сatsClientServices";
import { getFamiliesClientServices } from "./familyClientServices";

/**
 * Страницы отдельных пород.
 * Порода находится по слагу из URL, а дальше переиспользуются те же выборки,
 * что и для общих списков: в них уже есть и правило "только котята с семьёй",
 * и пагинация, и подстановка справочников. Своих запросов здесь нет намеренно —
 * иначе правила показа котят разъехались бы между общим каталогом и породой.
 */

export const getBreedsListClientService = () => getAllBreedsClientService();

/**
 * Всё для первого экрана страницы породы: сама порода и её котята.
 * Родители и семьи — отдельными запросами: они нужны ниже по странице и
 * не всегда сразу.
 */
export const getBreedPageClientService = async (
  slug: string,
  page: number,
  perPage: number,
) => {
  const breed = await getBreedBySlugClientService(slug);

  const kittens = await getKittensClientService(
    page,
    perPage,
    undefined,
    breed._id.toString(),
  );

  return {
    breed,
    kittens: kittens.items,
    pagination: kittens.pagination,
  };
};

export const getBreedKittensClientService = async (
  slug: string,
  page: number,
  perPage: number,
  color?: string,
) => {
  // Сначала порода: неизвестный слаг — это 404 страницы, а не 400 фильтра
  const breed = await getBreedBySlugClientService(slug);

  return getKittensClientService(page, perPage, color, breed._id.toString());
};

export const getBreedParentsClientService = async (
  slug: string,
  page: number,
  perPage: number,
) => {
  const breed = await getBreedBySlugClientService(slug);

  return getParentClientService(page, perPage, breed._id.toString());
};

export const getBreedFamiliesClientService = async (
  slug: string,
  page: number,
  perPage: number,
) => {
  const breed = await getBreedBySlugClientService(slug);

  return getFamiliesClientServices(page, perPage, breed._id.toString());
};
