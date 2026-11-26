import {
  logoutController,
  registrationController,
  signinController,
} from "../controllers/userControllers";
import { Router } from "express";
import { auth } from "../middlewares/auth";
import { ctrlWrapper } from "../utils/ctrlWrapper";

export const userRouter = Router();

// Регистрация закрыта авторизацией: роут заводит новых пользователей, а не
// открывает сайт наружу. Без auth любой желающий создавал себе аккаунт
// (и, прислав type: "Admin", сразу админский)
userRouter.post("/register", auth, ctrlWrapper(registrationController));

userRouter.post("/signin", ctrlWrapper(signinController));

userRouter.post("/logout", ctrlWrapper(logoutController));
