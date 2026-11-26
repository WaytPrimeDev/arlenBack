import { z } from "zod";
import { isValidObjectId } from "mongoose";
import { KittenStatus, Sex } from "../interface/kittenTypes";
import { MAX_IMAGES } from "../utils/images";
import { parseYoutubeId } from "../utils/youtube";

// multipart передаёт массивы как JSON-строку: '["url1","url2"]'
const jsonArrayField = (field: string) =>
  z.string().transform((raw, context) => {
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      context.addIssue({
        code: "custom",
        message: `${field} must be a JSON array`,
      });
      return z.NEVER;
    }
  });

const retainedImagesField = jsonArrayField("retainedImages").pipe(
  z.array(z.url()).max(MAX_IMAGES),
);

// Порядок фото целиком: full-URL сохранённого фото либо "new:<индекс файла>".
// Нужен, чтобы только что загруженное фото могло встать перед сохранёнными
// (первое фото итога — главное).
const imagesOrderField = jsonArrayField("imagesOrder").pipe(
  z.array(z.union([z.url(), z.string().regex(/^new:\d+$/)])).max(MAX_IMAGES),
);

const nonEmptyText = z.string().trim().min(1);

// Порода и цвет — только _id из справочников: имя подставляется из их
// коллекций, чтобы опечатку можно было исправить одной правкой в справочнике
const objectId = z
  .string()
  .trim()
  .refine((value) => isValidObjectId(value), "must be a valid id");

// Админка присылает ссылку в любом формате или сам id; пустая строка и "null"
// значат "отвязать видео" — иначе снять уже сохранённое видео было бы нельзя
const videoIdField = z.string().transform((raw, context) => {
  const value = raw.trim();
  if (!value || value === "null") return null;

  const id = parseYoutubeId(value);
  if (!id) {
    context.addIssue({
      code: "custom",
      message: "videoId must be a YouTube link or video id",
    });
    return z.NEVER;
  }
  return id;
});

// Ссылка на родителя из формы: пусто или "null" значит "родителя нет"
const parentRefField = z.string().transform((raw, context) => {
  const value = raw.trim();
  if (!value || value === "null") return null;

  if (!isValidObjectId(value)) {
    context.addIssue({ code: "custom", message: "must be a valid id" });
    return z.NEVER;
  }
  return value;
});

/**
 * Создание родителя.
 *
 * status, familyId, images и прочие служебные поля в схему не входят
 * НАМЕРЕННО: zod выбрасывает всё, чего в ней нет. До неё тело запроса уходило
 * в модель спредом, и клиент мог прислать, например, familyId — котёнок
 * создавался уже привязанным к семье, которая о нём не знает.
 */
export const createParentSchema = z.object({
  nameUa: nonEmptyText,
  nameEn: nonEmptyText,
  // Свой слаг необязателен: бек соберёт его из nameEn
  slug: z.string().trim().min(1).max(80).optional(),
  color: objectId,
  breed: objectId,
  sex: z.enum(Sex),
});

/**
 * Создание котёнка. Поля формы плоские, как их присылает админка:
 * mom/dad вместо parentId, breeding/pet вместо price.
 */
export const createKittenSchema = createParentSchema.extend({
  // Своё сообщение: дефолтное у zod звучит как "expected date, received Date"
  birthDay: z.coerce.date("дата рождения обязательна, формат YYYY-MM-DD"),
  mom: parentRefField.optional(),
  dad: parentRefField.optional(),
  // пустая строка — допустимое значение цены ("цена не указана")
  breeding: z.string().trim().optional(),
  pet: z.string().trim().optional(),
  // ссылка в любом формате или сам id; "" и "null" — видео нет
  videoId: videoIdField.optional(),
});

export const updateParentSchema = z.object({
  nameUa: nonEmptyText.optional(),
  nameEn: nonEmptyText.optional(),
  // Слаг меняем только если его прислали явно: он уже в ссылках
  slug: z.string().trim().min(1).max(80).optional(),
  color: objectId.optional(),
  breed: objectId.optional(),
  sex: z.enum(Sex).optional(),
  // отсутствует → фото не трогаем; "[]" → удалить все старые
  retainedImages: retainedImagesField.optional(),
  // отсутствует → сохранённые фото, следом новые
  imagesOrder: imagesOrderField.optional(),
});

export const updateKittenSchema = updateParentSchema.extend({
  birthDay: z.coerce.date().optional(),
  status: z.enum(KittenStatus).optional(),
  // цены приходят плоскими полями формы; пустая строка — допустимое значение
  breeding: z.string().trim().optional(),
  pet: z.string().trim().optional(),
  // отсутствует → видео не трогаем; "" → отвязать
  videoId: videoIdField.optional(),
});

export type CreateParentInput = z.infer<typeof createParentSchema>;
export type CreateKittenInput = z.infer<typeof createKittenSchema>;
export type UpdateParentInput = z.infer<typeof updateParentSchema>;
export type UpdateKittenInput = z.infer<typeof updateKittenSchema>;
