import createHttpError from "http-errors";
import mongoose from "mongoose";

import { deleteMultipleFromCloudinary } from "../utils/uploadToCloudinary";
import { KittenDataDto, ParentDataDto } from "../interface/kittenTypes";
import { KittenModel } from "../db/model/cats/KittenModel";
import { ParentModel } from "../db/model/cats/ParentModel";
import { FamilyModel } from "../db/model/family/FamilyModel";
import {
  applyImageChanges,
  assertImageCount,
  removeTempFiles,
  uploadImages,
  StoredImage,
} from "../utils/images";
import {
  UpdateKittenInput,
  UpdateParentInput,
} from "../validation/catSchemas";
import {
  assertFilterRefs,
  FILTER_POPULATE,
  filterLookupStages,
} from "../utils/filterRefs";
import { buildUniqueKittenSlug, buildUniqueParentSlug } from "../utils/slug";
import { purgeTelegramPostForKitten } from "./telegramPostServices";
import {
  assertParentExists,
  countFamilyKittens,
  findFamilyOfKitten,
  removeFamilyRecord,
} from "./familyServices";

/**
 * Мама и папа котёнка — существующие записи родителей. Без этой проверки
 * в parentId ложился любой присланный id, и котёнок получал ссылку в никуда
 * (в семье такая проверка была, при создании котёнка — нет).
 */
const assertParentRefs = async (parentId: {
  mom: string | null;
  dad: string | null;
}) => {
  await Promise.all([
    parentId.mom ? assertParentExists(parentId.mom, "мама") : Promise.resolve(),
    parentId.dad ? assertParentExists(parentId.dad, "папа") : Promise.resolve(),
  ]);
};

export const getParentService = async () => {
  const parents = await ParentModel.find().populate(FILTER_POPULATE);
  return parents;
};

const createParentRecord = async (
  data: ParentDataDto,
  photos: Express.Multer.File[],
) => {
  // 1. Ранняя валидация файлов и ссылок на справочники до начала загрузки
  assertImageCount(photos?.length ?? 0);
  await assertFilterRefs(data);

  // Слаг для адреса страницы родителя: свой или собранный из nameEn
  const slug = await buildUniqueParentSlug(data.slug ?? data.nameEn);

  // 2. Сжимаем и загружаем в Cloudinary. uploadImages работает по принципу
  //    "всё или ничего": при сбое на любом файле уже загруженные удаляются сами.
  //    Локальные файлы снимает обёртка addParentKittenService.
  const uploadedImages: StoredImage[] = await uploadImages(
    photos,
    "cats/parents",
  );

  // 3. Главное фото — первое в присланном порядке
  const images = uploadedImages.map((image, index) => ({
    ...image,
    isMain: index === 0,
  }));

  // 4. Сохраняем данные в БД
  try {
    const parent = await ParentModel.create({
      ...data,
      slug,
      images,
    });
    await parent.populate(FILTER_POPULATE);

    return {
      ...parent.toObject(),
    };
  } catch (error) {
    // Запись не удалась — убираем уже загруженные фото,
    // иначе в Cloudinary останутся сироты
    console.error("Database save failed, rolling back uploads", error);
    await deleteMultipleFromCloudinary(images.map((image) => image.full));

    // ValidationError схемы — это 400, а не "сервер сломался". Прежний
    // безусловный 500 ещё и подменял текст, скрывая причину отказа
    throw toHttpError(error, "Parent not found");
  }
};

//<------------------------------------------------------------------------------------------------------>//

/**
 * Временные файлы multer снимаются в finally на ВЕСЬ сервис.
 * Раньше чистка стояла только вокруг загрузки в Cloudinary, а отказ до неё
 * (неизвестный breed/color, пустой nameEn, занятый слаг) оставлял до
 * MAX_IMAGES файлов в TEMP_UPLOAD_DIR навсегда — их никто не убирал.
 */
export const addParentKittenService = async (
  data: ParentDataDto,
  photos: Express.Multer.File[],
) => {
  try {
    return await createParentRecord(data, photos);
  } finally {
    await removeTempFiles(photos ?? []);
  }
};

export const getKittensService = async (page: number, perPage: number) => {
  const skipCount = (page - 1) * perPage;

  const kittens = await KittenModel.aggregate([
    // 1. ПАГИНАЦИЯ (Обязательно первыми шагами для скорости!)
    // База берет только нужные 20 документов текущей страницы
    { $skip: skipCount },
    { $limit: perPage },

    // 2. JOIN: Подтягиваем данные из таблицы постов
    {
      $lookup: {
        from: "telegramposts", // Название коллекции в MongoDB (обычно маленькими буквами с 's' на конце)
        localField: "_id", // ID в текущей модели Kitten
        foreignField: "kittenId", // Поле связи в TelegramPost
        as: "telegramData",
      },
    },

    // 3. ДОБАВЛЯЕМ ФЛАГИ: есть ли пост, есть ли у него объявление и ссылка на него.
    //    hasAnnouncement нужен админке, чтобы после перезагрузки знать, что
    //    показывать — "добавить объявление" или "изменить/удалить"
    {
      $addFields: {
        isTelegramPublished: { $gt: [{ $size: "$telegramData" }, 0] },
        hasAnnouncement: {
          $gt: [
            {
              $size: {
                $filter: {
                  input: "$telegramData",
                  as: "post",
                  cond: { $ne: ["$$post.announcement", null] },
                },
              },
            },
            0,
          ],
        },
        telegramPostUrl: { $arrayElemAt: ["$telegramData.postUrl", 0] },
      },
    },

    // 4. ОЧИСТКА: Убираем служебный массив, чтобы не тащить его на фронтенд
    {
      $project: {
        telegramData: 0,
      },
    },

    // 5. ПОДСТАНОВКА СПРАВОЧНИКОВ: вместо id отдаём { _id, name } породы и цвета
    ...filterLookupStages,
  ]);

  return kittens;
};

export const getKittenByIdService = async (id: string) => {
  const kitten = await KittenModel.findById(id)
    .populate(FILTER_POPULATE)
    .lean();
  if (!kitten) {
    throw createHttpError(404, "Kitten not found");
  }
  return kitten;
};

export const getParentByIdService = async (id: string) => {
  const parent = await ParentModel.findById(id)
    .populate(FILTER_POPULATE)
    .lean();
  if (!parent) {
    throw createHttpError(404, "Parent not found");
  }
  return parent;
};

const createKittenRecord = async (
  data: KittenDataDto,
  photos: Express.Multer.File[],
) => {
  assertImageCount(photos?.length ?? 0);
  await assertFilterRefs(data);
  await assertParentRefs(data.parentId);

  const slug = await buildUniqueKittenSlug(data.slug ?? data.nameEn);

  // Локальные файлы снимает обёртка addKittenService
  const uploadedImages: StoredImage[] = await uploadImages(
    photos,
    "cats/kittens",
  );

  // Главное фото — первое в присланном порядке
  const images = uploadedImages.map((image, index) => ({
    ...image,
    isMain: index === 0,
  }));

  try {
    const kitten = await KittenModel.create({
      ...data,
      slug,
      images,
      // priceSchema типизирована строками, но "цена не указана" исторически
      // лежит в базе как null — поэтому приводим тип, не меняя значение
      price: data.price as unknown as { breeding?: string; pet?: string },
    });
    await kitten.populate(FILTER_POPULATE);

    return {
      ...kitten.toObject(),
      parentId: {
        mom: kitten.parentId?.mom?.toString() || null,
        dad: kitten.parentId?.dad?.toString() || null,
      },
    };
  } catch (error) {
    console.error("Database save failed, rolling back uploads", error);
    await deleteMultipleFromCloudinary(images.map((image) => image.full));

    // ValidationError схемы — 400: без этого недостающее обязательное поле
    // в теле запроса уезжало клиенту как 500
    throw toHttpError(error, "Kitten not found");
  }
};

/** Чистка временных файлов — см. addParentKittenService. */
export const addKittenService = async (
  data: KittenDataDto,
  photos: Express.Multer.File[],
) => {
  try {
    return await createKittenRecord(data, photos);
  } finally {
    await removeTempFiles(photos ?? []);
  }
};

//<------------------------------------------------------------------------------------------------------>//
// УДАЛЕНИЕ РОДИТЕЛЯ (Parent)
//<------------------------------------------------------------------------------------------------------>//

export const deleteParentService = async (parentId: string) => {
  // 1. Проверяем, существует ли родитель в БД
  const parent = await ParentModel.findById(parentId);
  if (!parent) {
    throw createHttpError(404, "Parent not found");
  }

  // 2. Извлекаем все URL изображений родителя
  const imageUrls = parent.images?.map((img) => img.full) || [];

  // 3. Удаляем изображения из Cloudinary
  if (imageUrls.length > 0) {
    await deleteMultipleFromCloudinary(imageUrls);
  }

  // 4. Отвязываем родителя от КОТЯТ (в KittenModel.parentId)
  await KittenModel.updateMany(
    { "parentId.mom": parentId },
    { $set: { "parentId.mom": null } },
  );
  await KittenModel.updateMany(
    { "parentId.dad": parentId },
    { $set: { "parentId.dad": null } },
  );

  // 5. Отвязываем родителя от СЕМЕЙ (в FamilyModel.parents)
  await FamilyModel.updateMany(
    { "parents.mom": parentId },
    { $set: { "parents.mom": null } },
  );
  await FamilyModel.updateMany(
    { "parents.dad": parentId },
    { $set: { "parents.dad": null } },
  );

  // 6. Удаляем сам документ родителя
  await ParentModel.findByIdAndDelete(parentId);

  return {
    message:
      "Parent successfully deleted and unlinked from kittens and families",
  };
};

//<------------------------------------------------------------------------------------------------------>//
// УДАЛЕНИЕ КОТЕНКА (Kitten)
//<------------------------------------------------------------------------------------------------------>//

export const deleteKittenService = async (kittenId: string) => {
  // 1. Проверяем, существует ли котенок в БД
  const kitten = await KittenModel.findById(kittenId);
  if (!kitten) {
    throw createHttpError(404, "Kitten not found");
  }

  // 1.1 Семью запоминаем ДО удаления котёнка: после него familyId уже негде
  //      взять, а по family.kittens семью не найти — там остаётся мусор.
  const family = await findFamilyOfKitten(kitten);

  // 1.2 Снимаем пост из Telegram и запись о нём: объявление о котёнке, которого
  //     больше нет, в канале оставаться не должно, а запись в базе постов без
  //     котёнка — это мусор, из-за которого котёнок считался бы опубликованным.
  //     force: отказ Telegram (нет прав, сообщение старше лимита) не должен
  //     делать котёнка неудаляемым — админке вернём предупреждение.
  const telegramPost = await purgeTelegramPostForKitten(kittenId, {
    force: true,
  });

  // 2. Извлекаем все URL изображений котенка
  const imageUrls = kitten.images?.map((img) => img.full) || [];

  // 3. Удаляем изображения из Cloudinary
  if (imageUrls.length > 0) {
    await deleteMultipleFromCloudinary(imageUrls);
  }

  // 4. Удаляем ID котенка из массива Kittens у всех РОДИТЕЛЕЙ
  // Mongoose сам найдет документы, где в массиве Kittens есть kittenId
  await ParentModel.updateMany(
    { Kittens: kittenId },
    { $pull: { Kittens: kittenId } },
  );

  // 5. Удаляем ID котенка из массива kittens у всех СЕМЕЙ
  await FamilyModel.updateMany(
    { kittens: kittenId },
    { $pull: { kittens: kittenId } },
  );

  // 6. Удаляем сам документ котенка
  await KittenModel.findByIdAndDelete(kittenId);

  // 7. Семья существует ради помёта: если удалённый котёнок был в ней
  //    последним, саму семью тоже убираем. Правило живёт здесь, а не в
  //    админке: мимо этого обработчика котёнка не удалить никак.
  //    Сбой на этом шаге не роняет запрос — котёнок уже удалён, поэтому
  //    уходит предупреждением, как и отказ Telegram.
  let removedFamily: { id: string; name: string } | null = null;
  let familyWarning: string | null = null;

  if (family) {
    try {
      // Считаем живые документы котят по обеим связям, исключая удалённого
      const remaining = await countFamilyKittens(family, kitten._id);

      if (remaining === 0) {
        await removeFamilyRecord(family._id);
        removedFamily = { id: String(family._id), name: family.name };
      }
    } catch (error) {
      familyWarning = "Котёнок удалён, но его семью убрать не удалось.";
      console.error(
        `Не удалось убрать опустевшую семью котёнка ${kittenId}`,
        error,
      );
    }
  }

  const telegramWarning = telegramPost.telegramFailed
    ? "Пост в Telegram удалить не удалось, уберите его в канале вручную"
    : telegramPost.partial
      ? "У поста сохранено только первое сообщение альбома: остальные фото проверьте в канале"
      : null;

  return {
    message:
      "Kitten successfully deleted and unlinked from parents and families",
    telegram: {
      hadPost: telegramPost.existed,
      // Пост снят из канала и из базы постов
      removed: telegramPost.existed && !telegramPost.telegramFailed,
      warning: telegramWarning,
    },
    // Админке нужно знать, удалилась ли семья, чтобы убрать её из своего
    // состояния без лишнего запроса; name — для текста пользователю
    family: {
      removed: Boolean(removedFamily),
      id: removedFamily?.id ?? null,
      name: removedFamily?.name ?? null,
      warning: familyWarning,
    },
  };
};

//<------------------------------------------------------------------------------------------------------>//
// ОБНОВЛЕНИЕ КОТЕНКА (Kitten) - Частичное обновление с логикой фотографий
//<------------------------------------------------------------------------------------------------------>//

export const updateKittenService = async (
  kittenId: string,
  input: UpdateKittenInput,
  newPhotos: Express.Multer.File[],
) => {
  try {
    const kitten = await KittenModel.findById(kittenId);
    if (!kitten) {
      throw createHttpError(404, "Kitten not found");
    }

    const { retainedImages, imagesOrder, breeding, pet, slug, ...fields } =
      input;
    await assertFilterRefs(fields);

    // Слаг трогаем только по явной просьбе; у записей до его появления
    // достраиваем, иначе save() не пройдёт валидацию
    if (slug !== undefined) {
      kitten.set("slug", await buildUniqueKittenSlug(slug, kittenId));
    } else if (!kitten.slug) {
      kitten.set(
        "slug",
        await buildUniqueKittenSlug(fields.nameEn ?? kitten.nameEn, kittenId),
      );
    }

    await applyImageChanges({
      currentImages: kitten.images,
      retainedUrls: retainedImages ?? kitten.images.map((image) => image.full),
      newFiles: newPhotos,
      folder: "cats/kittens",
      imagesOrder,
      persist: async (images) => {
        kitten.set({ ...fields, images });
        // точечно, чтобы не затереть вторую цену
        if (breeding !== undefined) kitten.set("price.breeding", breeding);
        if (pet !== undefined) kitten.set("price.pet", pet);
        await kitten.save(); // валидаторы схемы (enum'ы, 1..MAX_IMAGES фото) срабатывают здесь
      },
    });

    await kitten.populate(FILTER_POPULATE);
    return kitten.toObject();
  } catch (error) {
    throw toHttpError(error, "Kitten not found");
  } finally {
    await removeTempFiles(newPhotos);
  }
};

//<------------------------------------------------------------------------------------------------------>//
// ОБНОВЛЕНИЕ РОДИТЕЛЯ (Parent) - Частичное обновление с логикой фотографий
//<------------------------------------------------------------------------------------------------------>//

export const updateParentService = async (
  parentId: string,
  input: UpdateParentInput,
  newPhotos: Express.Multer.File[],
) => {
  try {
    const parent = await ParentModel.findById(parentId);
    if (!parent) {
      throw createHttpError(404, "Parent not found");
    }

    const { retainedImages, imagesOrder, slug, ...fields } = input;
    await assertFilterRefs(fields);

    if (slug !== undefined) {
      parent.set("slug", await buildUniqueParentSlug(slug, parentId));
    } else if (!parent.slug) {
      parent.set(
        "slug",
        await buildUniqueParentSlug(fields.nameEn ?? parent.nameEn, parentId),
      );
    }

    await applyImageChanges({
      currentImages: parent.images,
      retainedUrls: retainedImages ?? parent.images.map((image) => image.full),
      newFiles: newPhotos,
      folder: "cats/parents",
      imagesOrder,
      persist: async (images) => {
        parent.set({ ...fields, images });
        await parent.save(); // валидаторы схемы (enum sex, 1..MAX_IMAGES фото) срабатывают здесь
      },
    });

    await parent.populate(FILTER_POPULATE);
    return parent.toObject();
  } catch (error) {
    throw toHttpError(error, "Parent not found");
  } finally {
    await removeTempFiles(newPhotos);
  }
};

// Ошибки mongoose не несут HTTP-статуса — без этого errorHandler отдаёт 500
const toHttpError = (error: unknown, notFoundMessage: string) => {
  if (error instanceof mongoose.Error.ValidationError) {
    return createHttpError(400, error.message);
  }
  if (error instanceof mongoose.Error.DocumentNotFoundError) {
    // запись удалили между findById и save
    return createHttpError(404, notFoundMessage);
  }
  return error;
};
