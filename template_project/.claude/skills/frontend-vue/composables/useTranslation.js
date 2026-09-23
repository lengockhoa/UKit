/**
 * @file useTranslation.js
 * @description Hệ thống đa ngôn ngữ (i18n). Load bản dịch từ DB, dịch text qua hàm t().
 *
 * Cách dùng:
 *   1. Gọi translate() khi app init → load toàn bộ bản dịch vào state.objToTranslate
 *   2. Dùng t("text gốc") ở bất kỳ đâu → trả về bản dịch hoặc text gốc nếu chưa có
 *
 * @requires request - từ useRequest.js
 * @requires get_schema - từ state.js
 * @requires getSession - từ useSession.js
 */
var objToTranslate = {};

/**
 * Load toàn bộ bản dịch từ DB vào state.objToTranslate.
 * Dữ liệu lấy từ table "translation", filter theo ngôn ngữ hiện tại trong session.
 * @param {string} [page=""] - (Chưa sử dụng) Filter theo trang cụ thể
 * @returns {Promise<void>}
 * @example await translate() // gọi khi app init
 */
export const translate = async (page = "") => {
  const body = {
    schema: get_schema(),
    table: "translation",
    columns: ["origin", "local"],
    conditions: { "lang": getSession("language")},
    order_by: ["page"],
  };
  let resp = await request("select", body);
  state.objToTranslate = {};
  if (resp?.length > 0) {
    for (let i = 0; i < resp.length; i++) {
      if(!(resp[i]['origin'] in objToTranslate)){
        state.objToTranslate[resp[i]['origin']] = resp[i]['local'];
      }
    }
  }
};

/**
 * Dịch chuỗi text. Trả về bản dịch nếu có, nguyên gốc nếu chưa có.
 * Dùng ở template: {{ t("Agreement") }} hoặc trong JS: t("Save")
 * @param {string} str - Chuỗi gốc cần dịch
 * @returns {string} Bản dịch hoặc chuỗi gốc
 * @example t("Agreement") → "Hợp đồng" (nếu lang=vi)
 */
export const t = (str) => {
  if(str in state.objToTranslate){
    return state.objToTranslate[str];
  } else {
    return str;
  }
};