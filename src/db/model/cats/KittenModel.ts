import { Sex, KittenStatus } from "../../../interface/kittenTypes";
import { model, Schema } from "mongoose";
import { MAX_IMAGES, MIN_IMAGES } from "../../../utils/images";
import { YOUTUBE_ID } from "../../../utils/youtube";

const parentSchema = new Schema(
  {
    mom: { type: Schema.Types.ObjectId, ref: "Parent", default: null },
    dad: { type: Schema.Types.ObjectId, ref: "Parent", default: null },
  },
  { _id: false },
);

const imageSchema = new Schema(
  {
    full: { type: String, required: true },
    thumbnail: { type: String, required: true },
    mobile: { type: String, required: true },
    isMain: { type: Boolean, default: false },
  },
  { _id: false },
);
const priceSchema = new Schema(
  {
    breeding: { type: String, default: "null" },
    pet: { type: String, default: "null" },
  },
  { _id: false },
);

const kittenSchema = new Schema(
  {
    nameUa: { type: String, required: true },
    nameEn: { type: String, required: true },
    // Человекочитаемый адрес для страницы на клиенте
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    color: { type: Schema.Types.ObjectId, ref: "Color", required: true },
    birthDay: { type: Date, required: true },
    // userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    status: {
      type: String,
      enum: Object.values(KittenStatus),
      default: KittenStatus.OFFLINE,
    },
    breed: { type: Schema.Types.ObjectId, ref: "Breed", required: true },

    parentId: parentSchema,
    familyId: { type: Schema.Types.ObjectId, ref: "Family", default: null },
    sex: { type: String, enum: Object.values(Sex), required: true },

    price: { type: priceSchema, required: true },

    // Видео с YouTube: только id ролика (11 символов), ссылку собирает клиент.
    // null — видео у котёнка нет
    videoId: {
      type: String,
      default: null,
      validate: {
        validator: (value: string | null) =>
          value === null || YOUTUBE_ID.test(value),
        message: "videoId must be a YouTube video id",
      },
    },

    images: {
      type: [imageSchema],
      validate: [
        {
          validator: (arr: any[]) => arr.length >= MIN_IMAGES,
          message: `At least ${MIN_IMAGES} image is required`,
        },
        {
          validator: (arr: any[]) => arr.length <= MAX_IMAGES,
          message: `Max ${MAX_IMAGES} images allowed`,
        },
      ],
    },
  },
  {
    versionKey: false,
    timestamps: true,
  },
);

export const KittenModel = model("Kitten", kittenSchema);
