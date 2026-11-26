import { model, Schema } from "mongoose";
import { nameFields } from "./nameFields";

// Фото породы: тот же набор размеров, что и у котят/родителей,
// чтобы фронт работал с ними одинаково. Ровно одно фото на породу —
// для отдельного роута породы нужна одна обложка, а не галерея.
const breedImageSchema = new Schema(
  {
    full: { type: String, required: true },
    thumbnail: { type: String, required: true },
    mobile: { type: String, required: true },
  },
  { _id: false },
);

const breedSchema = new Schema(
  {
    ...nameFields,

    // Человекочитаемый адрес для роута породы на клиенте.
    // unique — чтобы два URL никогда не указывали на разные породы.
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },

    image: {
      type: breedImageSchema,
      required: true,
    },
  },
  {
    versionKey: false,
    timestamps: true,
  },
);

export const BreedModel = model("Breed", breedSchema);
