/**
 * 【設定ファイル】config.js（統合用・認証除外版）
 */
const CONFIG = {
  // Supabaseと連携する場合は true、ローカル動作確認は false
  USE_SUPABASE: true,

  SUPABASE_URL: "https://zmtsaqmbxycysveyozmv.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_3XIlz_nv2y-tRnnjWSHYDA_lpNnfEde"
};

let supabaseClient = null;
if (CONFIG.USE_SUPABASE && typeof window.supabase !== "undefined") {
  supabaseClient = window.supabase.createClient(
    CONFIG.SUPABASE_URL,
    CONFIG.SUPABASE_ANON_KEY
  );
}