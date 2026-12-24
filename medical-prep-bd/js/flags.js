/* The ONE list of Premium benefits. The site and the Worker both import it.
   A benefit can only be advertised if its flag is in this list, and every flag here is enforced in code:
     allQuestions   js/data.js    : the free pool is used instead of the whole bank
     noAds          js/ads.js     : no ad is drawn and no ad script is loaded
     explanations   worker/bank.js: the Worker sends non-free explanations only with this flag
     cloudSync      worker/premium.js + js/sync.js : progress is saved to the account
     premiumTests   js/views/exam.js : unlimited model/custom tests (free: one model test a day, up to 25 questions custom)
     proAnalytics   js/views/me.js : detailed progress analysis
     exportPdf      js/views/study.js : print / PDF of a set
   To add a flag: add one line here, enforce it where the user would use it, and it appears in the admin benefits table. */
export const FLAGS = {
  allQuestions: { label: "সব প্রশ্ন (ফ্রি সীমার বাইরের সবগুলো)", short: "সব প্রশ্ন", icon: "layers" },
  noAds: { label: "বিজ্ঞাপনমুক্ত ব্যবহার", short: "বিজ্ঞাপনমুক্ত", icon: "megaphone" },
  explanations: { label: "সব প্রশ্নের ব্যাখ্যা", short: "ব্যাখ্যা", icon: "bulb" },
  cloudSync: { label: "সব ডিভাইসে অগ্রগতি সিঙ্ক", short: "সিঙ্ক", icon: "repeat" },
  premiumTests: { label: "আনলিমিটেড মডেল ও কাস্টম টেস্ট", short: "আনলিমিটেড টেস্ট", icon: "play" },
  proAnalytics: { label: "বিস্তারিত অগ্রগতি বিশ্লেষণ", short: "বিশ্লেষণ", icon: "chart" },
  exportPdf: { label: "সেট প্রিন্ট ও পিডিএফ", short: "পিডিএফ", icon: "print" },
};
export const FLAG_KEYS = Object.keys(FLAGS);
/** expiry used for "lifetime" plans (1 Jan 2100) */
export const LIFETIME = 4102444800;
export const MAX_PENDING_ORDERS = 5;
export const SYNC_LIMIT = 150 * 1024;
export const CHUNK = 500;
