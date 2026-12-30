package app.youxu.client;

import java.util.Locale;

/** Picks the text that matches the phone's language: Chinese phones get Chinese, all others English. */
final class L {
    private L() {}

    static String t(String zh, String en) { return "zh".equals(Locale.getDefault().getLanguage()) ? zh : en; }
}
