/**
 * All site-wide settings live here. Most of them can also be changed later from
 * the admin panel (they are stored in the Cloudflare database and override these).
 */
export const CONFIG = {
  /** Cloudflare Worker address, e.g. "https://mcq-prep-api.yourname.workers.dev".
   *  Leave "" to run the site without a backend (admin panel and error reports are then disabled). */
  API_BASE: "",

  /** Where the question files live. "./data/" = same GitHub repo. You can also use a raw GitHub URL. */
  DATA_BASE: "./data/",

  /** Questions per practice set (সেট). Sets are built from the serial number so they never shift. */
  SET_SIZE: 50,

  BRAND: {
    name: "মেডিকেল প্রস্তুতি",
    tagline: "এমবিবিএস ও বিডিএস ভর্তি পরীক্ষার সম্পূর্ণ প্রস্তুতি",
  },

  DEVELOPER: {
    name: "FahimSRF",
    bio: "ওয়েবসাইট ডেভেলপার। প্রশ্ন বা উত্তরে ভুল পেলে, কিংবা কোনো পরামর্শ থাকলে টেলিগ্রামে জানান।",
    telegram: "https://t.me/FahimSRF",
    facebook: "",
  },

  /**
   * Model-test pattern. Edit freely. Defaults follow the usual Bangladesh MBBS admission
   * test as far as we know (100 marks, 60 minutes, 0.25 negative marking). Check the latest
   * official circular each year. The split must add up to `total`.
   */
  EXAM: {
    total: 100,
    minutes: 60,
    markPerQuestion: 1,
    negative: 0.25,
    pass: 40,
    split: { biology: 30, chemistry: 25, physics: 20, english: 15, gk: 10 },
  },

  /**
   * What to do with questions the data tool flagged as damaged (see data/data-report.json):
   *  "hide"  = students never see them (recommended until you fix them in the admin panel)
   *  "learn" = shown only in Learn mode, with a warning badge
   *  "show"  = shown everywhere
   */
  SUSPECT_POLICY: "hide",

  /** Colours and icons per subject. Unknown subjects get the "other" style automatically. */
  SUBJECT_STYLE: {
    biology: { color: "var(--bio)", icon: "leaf" },
    chemistry: { color: "var(--chem)", icon: "flask" },
    physics: { color: "var(--phys)", icon: "atom" },
    english: { color: "var(--eng)", icon: "english" },
    gk: { color: "var(--gk)", icon: "globe" },
    other: { color: "var(--brand)", icon: "book" },
  },

  /** Master switches. The admin panel can override both (সাইট সেটিংস > লগইন ও প্রিমিয়াম).
   *  Both off = the site works exactly as before: no login, no Premium, nothing locked. */
  LOGIN_ENABLED: false,
  PREMIUM_ENABLED: false,

  /** Only used when NO Worker is connected: lock all but this many questions in total (0 = off). It is a display limit in the
   *  browser. Anyone who opens the question files on GitHub can still read everything, so it is not real protection. */
  SOFT_FREE_LIMIT: 0,

  /** Bump when you change app files so installed phones fetch the new version. */
  VERSION: "1.2.0",
};
