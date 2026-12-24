/* Every error code the Worker can send, in Bangla. A code that is not listed here still shows a Bangla sentence (never raw English). */
import { t } from "./texts.js";

const ERR = {
  // sign in
  login_required: "এই কাজের জন্য গুগল দিয়ে লগইন করুন।", login_disabled: "এখন লগইন বন্ধ আছে।", banned: "এই অ্যাকাউন্ট বন্ধ করা হয়েছে। সাহায্যের জন্য যোগাযোগ করুন।",
  bad_google_token: "গুগল লগইন যাচাই করা যায়নি। আবার চেষ্টা করুন।", bad_google_audience: "গুগল লগইনের সেটআপ ঠিক নেই (ক্লায়েন্ট আইডি মেলেনি)।",
  google_token_expired: "লগইনের সময় পেরিয়ে গেছে। আবার চেষ্টা করুন।", email_not_verified: "গুগল অ্যাকাউন্টের ইমেইল যাচাই করা নেই।",
  google_not_configured: "গুগল লগইনের ক্লায়েন্ট আইডি এখনো বসানো হয়নি।", google_unreachable: "গুগলের সঙ্গে যোগাযোগ করা যায়নি। একটু পরে চেষ্টা করুন।",
  device_limit: "সর্বোচ্চ সংখ্যক ডিভাইসে লগইন করা আছে। একটি পুরোনো ডিভাইস সরিয়ে আবার চেষ্টা করুন।",
  not_an_admin: "এই ইমেইল অ্যাডমিন তালিকায় নেই।", admin_google_not_configured: "অ্যাডমিনের গুগল লগইন চালু করা হয়নি।",
  // orders
  premium_disabled: "এখন প্রিমিয়াম কেনা বন্ধ আছে।", plan_invalid: "প্ল্যানটি পাওয়া যায়নি বা বন্ধ আছে।", plan_expired: "এই প্ল্যানের মেয়াদ শেষ।",
  method_invalid: "পেমেন্ট মাধ্যমটি পাওয়া যায়নি।", sender_invalid: "পাঠানোর মোবাইল নম্বর ঠিক নয়। ০১XXXXXXXXX ফরম্যাটে লিখুন।",
  trx_invalid: "TrxID ঠিক নয়। পেমেন্ট মেসেজ থেকে দেখে আবার লিখুন।", duplicate_trx: "এই TrxID আগেই ব্যবহার করা হয়েছে।",
  too_many_pending: "আপনার অনেকগুলো অর্ডার যাচাইয়ের অপেক্ষায় আছে। আগেরগুলো শেষ হলে নতুন অর্ডার দিন।",
  coupon_invalid: "কুপন কোডটি ঠিক নয়।", coupon_expired: "কুপনের মেয়াদ শেষ।", coupon_not_for_plan: "এই কুপন এই প্ল্যানে চলবে না।", coupon_used_up: "কুপনটি আর ব্যবহার করা যাবে না।",
  order_not_found: "অর্ডারটি পাওয়া যায়নি।", bad_state: "অর্ডারটির অবস্থা আগেই বদলে গেছে। পাতা রিফ্রেশ করুন।", bad_action: "কাজটি বোঝা যায়নি।",
  bad_email: "ইমেইল ঠিক নয়।", flags_required: "অন্তত একটি সুবিধা বেছে নিন।", duration_required: "কত দিনের জন্য তা লিখুন।", bad_coupon: "কুপনের তথ্য ঠিক নয়।",
  // sync
  sync_not_allowed: "সিঙ্ক শুধু প্রিমিয়ামে পাওয়া যায়।", sync_too_large: "সিঙ্কের ডেটা অনেক বড়।", sync_conflict: "অন্য ডিভাইসে নতুন অগ্রগতি আছে। মিলিয়ে নেওয়া হচ্ছে।",
  // admin and import
  wrong_password: "পাসওয়ার্ড ভুল।", too_many_attempts: "অনেকবার ভুল দেওয়া হয়েছে। ১৫ মিনিট পরে চেষ্টা করুন।",
  admin_not_configured: "Worker-এ ADMIN_PASSWORD ও TOKEN_SECRET সেট করা হয়নি। সেটআপ গাইড দেখুন।",
  unauthorized: "লগইনের মেয়াদ শেষ। আবার লগইন করুন।", token_expired: "লগইনের মেয়াদ শেষ। আবার লগইন করুন।",
  duplicate_options: "দুটি অপশন হুবহু এক হতে পারবে না।", need_4_options: "চারটি অপশনই লাগবে।", explanation_too_long: "ব্যাখ্যা অনেক বড়।",
  too_many_items: "একসঙ্গে অনেক বেশি প্রশ্ন।", bad_subject: "বিষয়ের কোড ঠিক নয়।", added_needs_full_question: "যোগ করা প্রশ্নে প্রশ্ন, চারটি অপশন ও উত্তর লাগবে।",
  rights_required: "“এই প্রশ্ন ও ব্যাখ্যাগুলো আমার নিজের লেখা বা ব্যবহারের অনুমতি আছে” বাক্সে টিক দিন।", bad_rows: "একসঙ্গে সর্বোচ্চ ২৫০টি সারি পাঠানো যায়।",
  batch_not_found: "আপলোড ব্যাচটি পাওয়া যায়নি।", batch_undone: "এই ব্যাচ আগেই বাতিল করা হয়েছে।", already_undone: "এই ব্যাচ আগেই বাতিল করা হয়েছে।",
  only_last_batch: "শুধু সবচেয়ে শেষের ব্যাচটি বাতিল করা যায়।", batch_too_big: "ব্যাচটি অনেক বড়।", chunk_too_large: "এই অংশটি অনেক বড় হয়ে গেছে।",
  image_invalid: "ছবি PNG, JPG বা WebP হতে হবে এবং ছোট হতে হবে।", too_large: "ফাইলটি অনেক বড়।", bad_json: "তথ্যটি ঠিকমতো লেখা নয়।", bad_ids: "প্রশ্নের তালিকা ঠিক নয়।", bad_id: "প্রশ্নের আইডি ঠিক নয়।",
  plans_invalid: "প্ল্যানের তথ্য ঠিক নয় (নাম, দাম ও আইডি দেখুন)।", methods_invalid: "পেমেন্ট মাধ্যমের তথ্য ঠিক নয়।", benefits_invalid: "সুবিধার তালিকায় এমন কিছু আছে যা সাইটে চালু নেই।",
  faq_invalid: "প্রশ্নোত্তরের তথ্য ঠিক নয়।", free_invalid: "ফ্রি সীমার তথ্য ঠিক নয়।", pages_invalid: "পেজের লেখা ঠিক নয়।", payMessages_invalid: "বার্তার তথ্য ঠিক নয়।",
  rate_limited: "অনেক অনুরোধ পাঠানো হয়েছে। কিছুক্ষণ পরে চেষ্টা করুন।", not_found: "পাওয়া যায়নি।", server_error: "সার্ভারে সমস্যা হয়েছে। একটু পরে আবার চেষ্টা করুন।",
};
export const ERR_BN = ERR;
/** error thrown by api() -> Bangla sentence */
export function errMsg(e) {
  if (!e) return t("কিছু একটা সমস্যা হয়েছে।");
  const code = e.message || "";
  if (ERR[code]) return t(ERR[code]);
  if (/_too_large$/.test(code)) return t("লেখা বা ছবি অনেক বড়।");
  if (code === "Failed to fetch" || e.name === "AbortError" || code === "no_api") return t("ইন্টারনেট বা সার্ভারে পৌঁছানো যায়নি। একটু পরে আবার চেষ্টা করুন।");
  if (e.status === 429) return t("অনেক অনুরোধ পাঠানো হয়েছে। কিছুক্ষণ পরে চেষ্টা করুন।");
  return t("কিছু একটা সমস্যা হয়েছে। আবার চেষ্টা করুন।");
}
