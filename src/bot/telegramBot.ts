import { Telegraf, Markup } from "telegraf";
import { env } from "../utils/env";
import { getUserInfo } from "./telegramAction.ts/botController";

export const bot = new Telegraf(env.TG_BOT_TOKEN_OFFICIAL as string);

bot.start((ctx) => {
  return ctx.reply(
    "Меню:",
    Markup.inlineKeyboard([
      Markup.button.callback("Помощь", "help"),
      Markup.button.callback("Инфо", "info"),
      Markup.button.callback("Функции", "fsgs"),
    ]),
  );
});

bot.action("help", (ctx) => {
  ctx.answerCbQuery();
  ctx.reply("Это раздел помощи");
});

bot.action("info", (ctx) => {
  ctx.answerCbQuery();
  ctx.reply("Информация...");
});
bot.action("fsgs", (ctx) => {
  ctx.answerCbQuery();
  ctx.reply("Информация...");
});

bot.command("help", async (ctx) => {
  const userInfo = await getUserInfo("qwer");
  ctx.reply(userInfo);
});

export const startTelegramBot = async () => {
  bot.launch();

  // Печатаем, кем и куда будет публиковать бэкенд: иначе расхождение между
  // .env и окружением процесса видно только по ошибке от Telegram
  try {
    const me = await bot.telegram.getMe();
    console.log(
      `Telegram bot started: @${me.username} (id ${me.id}), канал: ${env.TELEGRAM_CHANNEL_ID}`,
    );
  } catch (error) {
    console.error(
      "Telegram bot: не удалось получить getMe, проверьте токен",
      error instanceof Error ? error.message : error,
    );
  }
};
