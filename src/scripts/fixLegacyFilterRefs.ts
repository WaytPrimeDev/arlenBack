/**
 * Одноразовая миграция: строки-подписи в ссылках на справочники → ObjectId.
 *
 * Наследие времён до справочников: в части записей в полях breed/color лежит
 * не ссылка, а подпись — "n03 (Seal Bicolour)", "Ragdoll", "BLH". populate
 * ронял на такой записи CastError'ом весь список (теперь такая ссылка просто
 * отдаётся как null, см. attachRefs), но саму запись всё равно надо починить:
 * без ссылки она не попадает ни в один фильтр.
 *
 * Запуск: сначала всегда без флага — только отчёт, база не меняется:
 *   npx ts-node src/scripts/fixLegacyFilterRefs.ts
 * Запись в базу — явным флагом:
 *   npx ts-node src/scripts/fixLegacyFilterRefs.ts --apply
 *
 * Записи, которым не нашлось пары в справочнике, не трогаются: их имена
 * печатаются в конце, чтобы сопоставить руками.
 */
import mongoose from "mongoose";
import { config as loadEnvFile } from "dotenv";

loadEnvFile({ override: true });

const APPLY = process.argv.includes("--apply");

// Какие поля в каких коллекциях ссылаются на какой справочник
const TARGETS: { collection: string; field: "breed" | "color" }[] = [
  { collection: "families", field: "breed" },
  { collection: "families", field: "color" },
  { collection: "kittens", field: "breed" },
  { collection: "kittens", field: "color" },
  { collection: "parents", field: "breed" },
  { collection: "parents", field: "color" },
];

const DICTIONARIES: Record<"breed" | "color", string> = {
  breed: "breeds",
  color: "colors",
};

/**
 * Один и тот же цвет в старых записях подписан по-разному, поэтому для каждой
 * записи справочника кладём в таблицу поиска несколько вариантов ключа:
 * само имя, имя без пробелов и регистра, и части подписи вида "код (Имя)".
 */
const keyVariants = (value: string): string[] => {
  const text = value.trim();
  const variants = new Set<string>([text]);

  const inBrackets = text.match(/\(([^)]+)\)/)?.[1];
  if (inBrackets) variants.add(inBrackets);

  const beforeBrackets = text.split("(")[0];
  if (beforeBrackets) variants.add(beforeBrackets);

  return [...variants]
    .map((variant) => variant.toLowerCase().replace(/[^a-z0-9а-яёіїє]/gi, ""))
    .filter(Boolean);
};

const main = async () => {
  const uri = process.env.MONGODB_STRING;
  if (!uri) throw new Error("MONGODB_STRING не задан");

  await mongoose.connect(uri);
  const db = mongoose.connection.db!;

  // Справочники читаем сырыми: схемы здесь не нужны и только мешают
  const lookups: Record<string, Map<string, mongoose.Types.ObjectId>> = {};
  for (const [field, collection] of Object.entries(DICTIONARIES)) {
    const map = new Map<string, mongoose.Types.ObjectId>();
    const docs = await db.collection(collection).find({}).toArray();
    for (const doc of docs) {
      const names = [doc.nameUa, doc.nameEn, doc.nameLang3, doc.nameLang4]
        .filter((name): name is string => typeof name === "string");
      for (const name of names) {
        for (const key of keyVariants(name)) {
          // Первый победил: справочник маленький, коллизии стоит увидеть глазами
          if (!map.has(key)) map.set(key, doc._id as mongoose.Types.ObjectId);
        }
      }
    }
    lookups[field] = map;
  }

  const unmatched: string[] = [];
  let fixed = 0;

  for (const { collection, field } of TARGETS) {
    const docs = await db
      .collection(collection)
      .find({ [field]: { $type: "string" } })
      .toArray();

    for (const doc of docs) {
      const raw = String(doc[field]);
      const match = keyVariants(raw)
        .map((key) => lookups[field].get(key))
        .find(Boolean);

      if (!match) {
        unmatched.push(`${collection}.${field}  _id=${doc._id}  "${raw}"`);
        continue;
      }

      console.log(
        `${APPLY ? "fix " : "план"} ${collection}.${field} _id=${doc._id}: "${raw}" → ${match}`,
      );

      if (APPLY) {
        await db
          .collection(collection)
          .updateOne({ _id: doc._id }, { $set: { [field]: match } });
      }
      fixed += 1;
    }
  }

  console.log(
    `\n${APPLY ? "Исправлено" : "Можно исправить"}: ${fixed}. Без пары: ${unmatched.length}`,
  );
  if (unmatched.length > 0) {
    console.log("Не нашлось в справочнике (сопоставьте руками):");
    unmatched.forEach((line) => console.log("  " + line));
  }
  if (!APPLY && fixed > 0) {
    console.log("\nНичего не записано. Для записи повторите с --apply");
  }

  await mongoose.disconnect();
};

main().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect();
  process.exit(1);
});
