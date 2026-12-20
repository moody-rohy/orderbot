import type { Lang } from "../domain";
import { CHOOSE_LANGUAGE, LANGUAGE_NAMES } from "./i18n";
import type { Button, ConversationState, EngineContext, EngineDeps, EngineResult, Inbound } from "./types";
import { GREETINGS, KEYWORDS, splitPayload } from "./helpers";
import { AfterOrderFlow } from "./after-order-flow";

/**
 * The conversation engine: a pure state machine.
 * Given the stored state and one customer input it returns the next state and the replies.
 * It knows nothing about Telegram, WhatsApp or the database — adapters handle that.
 */
export async function handleInput(
  state: ConversationState,
  input: Inbound,
  ctx: EngineContext,
  deps: EngineDeps,
): Promise<EngineResult> {
  const session = new Session(structuredClone(state), ctx, deps);
  await session.dispatch(input);
  session.endTurn();
  return session.result();
}

/** Routes each input; the flows live in the classes it extends. */
class Session extends AfterOrderFlow {
  async dispatch(input: Inbound): Promise<void> {
    await this.loadTurn(input);
    if (input.kind === "button") return this.onButton(input.payload);
    if (input.kind === "photo") return this.receivePhoto(input.ref);

    const text = input.text.trim();
    // A note is free text ("hi, no ice please"), so only a slash command escapes it.
    if (this.state.step === "awaitingNote" && !text.startsWith("/")) return this.receiveNote(text);
    if (this.state.step === "awaitingPromo" && !text.startsWith("/")) return this.receivePromo(text);
    if (GREETINGS.test(text)) return this.greet();

    // While collecting details, free text is the answer (unless it's a slash command).
    if (!text.startsWith("/")) {
      switch (this.state.step) {
        case "awaitingAddress":
          return this.receiveAddress(text);
        case "awaitingName":
          return this.receiveName(text);
        case "awaitingPhone":
          return this.receivePhone(text);
      }
    }

    if (!this.state.lang) return this.greet();

    const keyword = KEYWORDS.find(([re]) => re.test(text.replace(/^\//, "")));
    if (keyword) return this.onButton(keyword[1]);

    this.fallback();
  }

  protected async onButton(payload: string): Promise<void> {
    const [action, arg] = splitPayload(payload);

    const langs = this.ctx.settings.languages;
    if (action === "lang" && (langs as string[]).includes(arg)) {
      this.state.lang = arg as Lang;
      return this.mainMenu();
    }
    if (!this.state.lang) return this.greet();

    // Any other button abandons an item whose options were being chosen.
    if (!["opt", "optdone", "optback"].includes(action) && this.state.pendingLine) {
      this.state.pendingLine = null;
      if (this.state.step === "choosingOptions") this.state.step = "browsing";
    }

    switch (action) {
      case "opt":
        return this.chooseOption(arg);
      case "optdone":
        return this.finishGroup(arg);
      case "optback":
        return this.abandonOptions();
      case "home":
        this.state.step = "browsing";
        return this.mainMenu();
      case "switchlang": {
        // Two languages: flip. Three: ask.
        const others = langs.filter((l) => l !== this.lang);
        if (others.length === 1) {
          this.state.lang = others[0];
          return this.mainMenu();
        }
        this.say(langs.map((l) => CHOOSE_LANGUAGE[l]).join(" / ") + ":", [this.languageButtons()]);
        return;
      }
      case "menu":
        this.state.step = "browsing";
        return this.showCategories();
      case "cat":
        return this.showCategory(arg);
      case "add":
        return this.addItem(arg);
      case "inc":
        return this.changeQty(arg, +1);
      case "dec":
        return this.changeQty(arg, -1);
      case "rm":
        return this.changeQty(arg, -Infinity);
      case "cart":
        this.state.step = "browsing";
        return this.showCart();
      case "clear":
        this.state.cart = [];
        this.say(this.s.cartCleared, this.mainMenuButtons());
        return;
      case "checkout":
        return this.checkout();
      case "ful":
        return this.chooseFulfilment(arg);
      case "nonote":
        return this.skipNote();
      case "when":
        return this.chooseTime(arg);
      case "zone":
        return this.chooseZone(arg);
      case "promo":
        return this.askPromo();
      case "nopromo":
        return this.skipPromo();
      case "confirm":
        return this.confirm();
      case "paylater":
        return this.payLater();
      case "cancel":
        this.state.step = "browsing";
        this.say(this.s.orderCancelledByUser, this.mainMenuButtons());
        return;
      case "forgetme":
        return this.forgetMe();
      case "track":
        return this.track();
      case "rate":
        return this.rate(arg);
      case "reorder":
        return this.reorder();
      case "ocancel":
        return this.askCancel(arg);
      case "ocancelok":
        return this.cancelOrder(arg);
      case "faq":
        return this.faq(arg);
      default:
        this.fallback();
    }
  }

  // ---------- Greeting & menus ----------

  protected greet() {
    const { settings } = this.ctx;
    this.state.step = "start";
    if (settings.languages.length > 1) {
      // One welcome per language (a Chinese one left empty would repeat the English).
      const welcomes = settings.languages.map((l) => this.welcomeText(l)).filter((w, i, all) => w && all.indexOf(w) === i);
      const choose = settings.languages.map((l) => CHOOSE_LANGUAGE[l]).join(" / ");
      this.say(`👋 *${settings.businessName}*\n${welcomes.join("\n")}\n\n${choose}:`, [this.languageButtons()]);
      return;
    }
    this.state.step = "browsing";
    this.say(`👋 *${settings.businessName}*\n${this.welcomeText(this.lang)}`, this.mainMenuButtons());
  }

  /** The shop's welcome in `lang`; Chinese falls back to English. */
  protected welcomeText(lang: Lang): string {
    const { welcomeEn, welcomeMs, welcomeZh } = this.ctx.settings;
    return lang === "ms" ? welcomeMs : lang === "zh" ? welcomeZh || welcomeEn : welcomeEn;
  }

  protected languageButtons(): Button[] {
    return this.ctx.settings.languages.map((l) => ({ label: LANGUAGE_NAMES[l], payload: `lang:${l}` }));
  }

  protected mainMenu() {
    this.state.step = "browsing";
    this.say(this.s.mainMenuPrompt, this.mainMenuButtons());
  }

  protected mainMenuButtons(): Button[][] {
    const s = this.s;
    const rows: Button[][] = [
      [{ label: s.btnViewMenu, payload: "menu" }],
      // Returning customers (they've given their name before) can repeat their last order.
      ...(this.state.customerName ? [[{ label: s.btnReorder, payload: "reorder" }]] : []),
      [
        { label: this.cartLabel(), payload: "cart" },
        { label: s.btnTrack, payload: "track" },
      ],
      [
        { label: s.btnHours, payload: "faq:hours" },
        { label: s.btnLocation, payload: "faq:location" },
        { label: s.btnPayment, payload: "faq:payment" },
      ],
    ];
    if (this.ctx.settings.languages.length > 1) {
      // Two languages: name the other one, as before ("🌐 Bahasa Melayu"). Three: "🌐 Language".
      const others = this.ctx.settings.languages.filter((l) => l !== this.lang);
      rows.push([{ label: others.length === 1 ? `🌐 ${LANGUAGE_NAMES[others[0]]}` : s.btnLanguage, payload: "switchlang" }]);
    }
    return rows;
  }

  protected cartLabel(): string {
    const count = this.state.cart.reduce((n, l) => n + l.qty, 0);
    return count > 0 ? `${this.s.btnCart} (${count})` : this.s.btnCart;
  }
}

export { lineKey, NOTE_MAX, readyMinutes } from "./helpers";
export { paymentReceivedMessage, statusUpdateMessage } from "./messages";
