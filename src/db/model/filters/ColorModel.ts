import { model, Schema } from "mongoose";
import { nameFields } from "./nameFields";

const colorSchema = new Schema(
  {
    ...nameFields,
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

export const ColorModel = model("Color", colorSchema);
