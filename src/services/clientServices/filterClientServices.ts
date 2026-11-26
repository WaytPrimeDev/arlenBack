import { BreedModel } from "../../db/model/filters/BreedModel";
import { ColorModel } from "../../db/model/filters/ColorModel";
import createHttpError from "http-errors";
import { NAME_SELECT } from "../../db/model/filters/nameFields";
import {
  breedHasVisibleKitten,
  visibleRefIds,
} from "../../utils/familyGate";

const BREED_SELECT = `${NAME_SELECT} slug image`;

/**
 * Породу и цвет клиент видит только пока есть котёнок этого цвета/породы с
 * семьёй — правило целиком в utils/familyGate. Котёнок без семьи в каталог не
 * попадает, поэтому и его порода с цветом наружу не идут: иначе и фильтр, и
 * карточка породы ведут в пустой список.
 *
 * Фронту нужны id (его он отправляет назад в фильтре) и name (подпись),
 * а у породы ещё слаг с картинкой — для её отдельной страницы.
 *
 * Пустой список — не ошибка, а состояние каталога без семей: фильтру
 * достаточно показать ноль вариантов.
 */
export const getColorsClientService = async () => {
  const colorIds = await visibleRefIds("color");

  return ColorModel.find({ _id: { $in: colorIds } })
    .select(NAME_SELECT)
    .sort({ nameUa: 1 })
    .lean();
};

export const getBreedClientService = async () => {
  const breedIds = await visibleRefIds("breed");

  return BreedModel.find({ _id: { $in: breedIds } })
    .select(BREED_SELECT)
    .sort({ nameUa: 1 })
    .lean();
};

/**
 * Раньше отдавал весь справочник — для страниц пород без котят.
 * Теперь порода без котёнка с семьёй наружу не идёт нигде, так что список
 * тот же, что у фильтров. Роут оставлен, чтобы не ломать собранный фронт.
 */
export const getAllBreedsClientService = () => getBreedClientService();

/**
 * Одна порода по слагу из URL — для обложки и заголовка её страницы.
 * Скрытая порода даёт 404, а не пустую страницу: её нет ни в одном списке,
 * значит и адреса у неё для клиента нет.
 */
export const getBreedBySlugClientService = async (slug: string) => {
  const breed = await BreedModel.findOne({ slug: slug.trim().toLowerCase() })
    .select(BREED_SELECT)
    .lean();

  if (!breed || !(await breedHasVisibleKitten(breed._id))) {
    throw createHttpError(404, "Breed not found");
  }
  return breed;
};
