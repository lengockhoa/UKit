/**
 * @file useRequest.js
 * @description HTTP request composable — wrapper duy nhất cho mọi API call trong hệ thống.
 * Tự động GZIP compress/decompress, quản lý loading state global (state.loading).
 *
 * ⚠️  QUAN TRỌNG: Không được dùng fetch() hay axios() trực tiếp. Luôn dùng 3 hàm chính:
 *   - request()     → gọi API thông thường (JSON)
 *   - requestForm() → upload file (multipart/form-data)
 *   - request_origin() → gọi endpoint custom (không qua /api/ prefix)
 *
 * @requires pako - Thư viện GZIP compression
 * @requires axios - HTTP client
 */
import axios from "axios";
import pako from "pako";


/**
 * Giải nén dữ liệu GZIP từ base64 string → JSON string
 * @param {string} compressedData - Dữ liệu đã nén dạng base64
 * @returns {string} Chuỗi JSON đã giải nén
 */
export const decompressData = (compressedData) => {
  // Convert the compressed data (base64 string) to a Uint8Array
  const compressedUint8Array = Uint8Array.from(atob(compressedData), c => c.charCodeAt(0));
  // Decompress the data using pako
  const decompressedUint8Array = pako.ungzip(compressedUint8Array);
  // Convert the decompressed data to a string
  const decompressedString = new TextDecoder().decode(decompressedUint8Array);
  // Now you can use decompressedString as needed
  return decompressedString;
};

/**
 * Nén dữ liệu thành GZIP base64 string
 * @param {string} data - Chuỗi cần nén
 * @returns {string} Dữ liệu đã nén dạng base64
 */
export const compressData = (data) => {
  // Convert the string data to a Uint8Array
  const inputUint8Array = new TextEncoder().encode(data);
  // Compress the data using pako
  const compressedUint8Array = pako.gzip(inputUint8Array);
  // Convert the compressed data to a base64 string
  const compressedData = btoa(String.fromCharCode(...new Uint8Array(compressedUint8Array.buffer)));
  // Now you can use compressedData as needed
  return compressedData;
};
/**
 * Gọi API tới endpoint custom (baseURL gốc, KHÔNG qua /api/ prefix).
 * Dùng khi cần gọi endpoint đặc biệt nằm ngoài cấu trúc /api/ chuẩn.
 * Tự động decompress GZIP nếu response là string.
 * @param {string} url - Đường dẫn endpoint (vd: "custom/report")
 * @param {Object} data - Request body hoặc query params
 * @param {"post"|"get"} [method="post"] - HTTP method
 * @returns {Promise<Object|Array>} Response data đã parse, trả [] nếu lỗi
 * @example
 * const res = await request_origin("export/excel", { id: 123 })
 */
export const request_origin = async (url, data = {}, method = "post") => {
  const ax = axios.create({
    baseURL: baseurl() + "/",
  });
  if (method === "get") {
    data = { params: data };
  }
  try {
    state.loading_count += 1;
    if (state.loading_count === 1) {
      state.loading = true;
    }
    let response = await ax[method.toLowerCase()](url, data);
    if(typeof response?.data === 'object'){
      return response?.data;
    } else {
      const gzipBuffer = decompressData(response?.data);
      return JSON.parse(gzipBuffer);
    }
  } catch {
    return [];
  } finally {
    // C80-11: decrement on every path — a thrown request must not wedge the
    // global loading spinner forever.
    state.loading_count -= 1;
    if (state.loading_count <= 0) {
      state.loading_count = 0;
      state.loading = false;
    }
  }
};
/**
 * Hàm gọi API chính — dùng cho mọi request JSON thông thường.
 * BaseURL: baseurl() + "api/" → tự động nối prefix /api/.
 * Tự động GZIP compress request, decompress response.
 * Quản lý state.loading toàn cục (trừ khi with_loading=false).
 * @param {string} url - API endpoint (vd: "/select", "/save", "/delete")
 * @param {Object} [data={}] - Request body (POST) hoặc query params (GET)
 * @param {"post"|"get"} [method="post"] - HTTP method
 * @param {boolean} [with_loading=true] - Có hiển thị loading spinner không
 * @returns {Promise<Object|Array>} Response data đã parse, trả [] nếu lỗi
 * @example
 * // GET danh sách
 * const list = await request("/select", { schema: get_schema(), table: "branch" }, "get")
 * // POST lưu dữ liệu
 * const res = await request("/save", { schema: get_schema(), table: "branch", ...workingObj })
 */
export const request = async (url, data = {}, method = "post", with_loading=true) => {
  const ax = axios.create({
    baseURL: baseurl() + "api/",
  });
  const headers = { 'Content-Type': 'application/json', 'is_compress': 'true'};
  if (method === "get") {
    data = { params: data, headers: headers };
  }
  try {
    if(with_loading){
      state.loading_count += 1;
      if (state.loading_count === 1) {
        state.loading = true;
      }
    }
    let response = null;
    if(method === 'post'){
      response = await ax[method.toLowerCase()](url, data, {headers: headers});
    } else {
      response = await ax[method.toLowerCase()](url,data );
    }
    let to_return = [];
    if(typeof response?.data === 'object'){
      to_return = response?.data;
    } else {
      const gzipBuffer = decompressData(response?.data);
      to_return = JSON.parse(gzipBuffer);
    }
    return to_return;
  } catch {
    return [];
  } finally {
    // C80-09: decrement on every path — a thrown request must not wedge the
    // global loading spinner forever.
    if(with_loading){
      state.loading_count -= 1;
      if (state.loading_count <= 0) {
        state.loading_count = 0;
        state.loading = false;
      }
    }
  }
};

/**
 * Gọi API upload file — dùng multipart/form-data.
 * Dùng khi cần upload file (ảnh, excel, pdf...).
 * @param {string} url - API endpoint (vd: "/upload")
 * @param {FormData|Object} [data={}] - FormData chứa file và metadata
 * @param {"post"} [method="post"] - Luôn là POST
 * @param {boolean} [with_loading=true] - Có hiển thị loading spinner không
 * @returns {Promise<Object|Array>} Response data đã parse, trả [] nếu lỗi
 * @example
 * const formData = new FormData()
 * formData.append("file", file)
 * formData.append("schema", get_schema())
 * const res = await requestForm("/upload", formData)
 */
export const requestForm = async (url, data = {}, method = "post", with_loading=true) => {
  const ax = axios.create({
    baseURL: baseurl() + "api/",
  });
  const headers = { 'Content-Type': 'multipart/form-data' };
  try {
    if(with_loading){
      state.loading_count += 1;
      if (state.loading_count === 1) {
        state.loading = true;
      }
    }
    let response = await ax['post'](url, data, { headers: headers });
    let to_return = [];
    if(typeof response?.data === 'object'){
      to_return = response?.data;
    } else {
      const gzipBuffer = decompressData(response?.data);
      to_return = JSON.parse(gzipBuffer);
    }
    return to_return;
  } catch {
    return [];
  } finally {
    // C80-10: decrement on every path — a thrown request must not wedge the
    // global loading spinner forever.
    if(with_loading){
      state.loading_count -= 1;
      if (state.loading_count <= 0) {
        state.loading_count = 0;
        state.loading = false;
      }
    }
  }
};

/**
 * Gọi API đăng nhập — endpoint riêng: baseurl() + "user/login"
 * @param {Object} [data={}] - { username, password }
 * @param {"post"} [method="post"] - HTTP method
 * @returns {Promise<Object|Array>} User data hoặc [] nếu lỗi
 */
export const requestLogin = async (data = {}, method = "post") => {
  const ax = axios.create({
    baseURL: baseurl() + "user/login",
  });
  try {
    let response = await ax[method.toLowerCase()]("", data);
    return response?.data;
  } catch {
    return [];
  }
};
/**
 * Gửi email qua API — endpoint: baseurl() + "send_email/send_email"
 * @param {Object} [data={}] - Nội dung email { to, subject, body, ... }
 * @returns {Promise<Object|Array>} Kết quả gửi mail hoặc [] nếu lỗi
 */
export const requestSendmail = async (data = {}) => {
  const ax = axios.create({
    baseURL: baseurl() + "send_email/send_email",
  });
  try {
    let response = await ax['post']("", data);
    return response?.data;
  } catch {
    return [];
  }
};
