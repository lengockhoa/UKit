/**
 * @file utils.js
 * @description Utility functions dùng chung — auto-import toàn cục.
 * Gồm: format date/number, validation, navigation, UI helpers, data transformation.
 *
 * Tất cả đều là pure functions (trừ go_to_page, go_back, show_message dùng side-effect).
 */
import _dayjs from 'dayjs';

/**
 * Wrapper dayjs — dùng thay cho import dayjs trực tiếp
 * @param {...*} args - Tham số truyền vào dayjs (date string, Date object, ...)
 * @returns {import('dayjs').Dayjs} dayjs instance
 */
export function dayjs(...args) {
  return _dayjs(...args)
};

/**
 * Format ngày tháng theo type chỉ định
 * @param {string|Date} date - Ngày cần format
 * @param {"time"|"datetime"|"date"|"read_date"|"read_datetime"} [type] - Kiểu format
 *   - "time"          → "HH:mm:ss"
 *   - "datetime"      → "YYYY-MM-DD HH:mm:ss"
 *   - "date"          → "YYYY-MM-DD"
 *   - "read_date"     → "DD/MM/YYYY" (hiển thị cho user)
 *   - "read_datetime" → "DD/MM/YYYY HH:mm:ss"
 *   - mặc định        → "YYYY-MM-DD"
 * @returns {string} Chuỗi ngày đã format, trả "" nếu date null/blank
 */
export const formatDate = (date, type) => {
  if (check_is_null_or_blank(date)) {
    return "";
  }
  if (type === "time") {
    return dayjs(date).format("HH:mm:ss");
  }
  if (type === "datetime") {
    return dayjs(date).format("YYYY-MM-DD HH:mm:ss");
  }
  if (type === "date") {
    return dayjs(date).format("YYYY-MM-DD");
  }
  if (type === "read_date") {
    return dayjs(date).format("DD/MM/YYYY");
  }
  if (type === "read_datetime") {
    return dayjs(date).format("DD/MM/YYYY HH:mm:ss");
  }
  return dayjs(date).format("YYYY-MM-DD");
};

/**
 * Tạo mảng các ngày liên tiếp từ fromDate đến toDate
 * @param {string|Date} fromDate - Ngày bắt đầu
 * @param {string|Date} toDate - Ngày kết thúc
 * @returns {Array<string>} Mảng ngày format "YYYY-MM-DD"
 * @example getDateList("2024-01-01", "2024-01-03") → ["2024-01-01", "2024-01-02", "2024-01-03"]
 */
export const getDateList = (fromDate, toDate) => {
  const end = dayjs(toDate);
  const dateArray = [];
  let currentDate = dayjs(fromDate);
  while (currentDate.isBefore(end) || currentDate.isSame(end, "day")) {
    let formattedDate = currentDate.format("YYYY-MM-DD");
    dateArray.push(formattedDate);
    currentDate = currentDate.add(1, "day");
  }
  return dateArray;
};

/**
 * Format số với dấu phân cách hàng nghìn và số thập phân
 * @param {number|string} num - Số cần format
 * @param {string} [separator="."] - Ký tự phân cách hàng nghìn
 * @param {number} [decimal=2] - Số chữ số thập phân
 * @returns {string} Số đã format, trả "" nếu num null/blank
 * @example formatNumber(1234567.8) → "1.234.567.80"
 */
export const formatNumber = (num, separator = ".", decimal = 2) => {
  if (check_is_null_or_blank(num)) {
    return "";
  }
  num = parseFloat(num);
  return num.toFixed(decimal).replace(/\B(?=(\d{3})+(?!\d))/g, separator);
};

/**
 * Lấy chiều cao màn hình (chỉ chạy client-side)
 * @returns {number|undefined} window.innerHeight
 */
export const screen_height = () => {
  if (process.client) {
    return window.innerHeight;
  }
};

/**
 * Kiểm tra arr1 có chứa tất cả phần tử của arr2 không
 * @param {Array} arr1 - Mảng nguồn
 * @param {Array} arr2 - Mảng cần kiểm tra
 * @returns {boolean} true nếu arr1 chứa tất cả phần tử arr2
 */
export const arraysContainAllElements = (arr1, arr2) => {
  return arr2.every((element) => arr1.includes(element));
};

/**
 * Bỏ dấu tiếng Việt — chuyển chuỗi có dấu thành không dấu (dùng cho search/filter)
 * @param {string} str - Chuỗi tiếng Việt có dấu
 * @returns {string} Chuỗi lowercase không dấu, đã loại ký tự đặc biệt
 * @example bodautiengviet("Nguyễn Văn A") → "nguyen van a"
 */
export const bodautiengviet = (str) => {
  str = str.toString().toLowerCase();
  str = str.replace(/à|á|ạ|ả|ã|â|ầ|ấ|ậ|ẩ|ẫ|ă|ằ|ắ|ặ|ẳ|ẵ/g, "a");
  str = str.replace(/è|é|ẹ|ẻ|ẽ|ê|ề|ế|ệ|ể|ễ/g, "e");
  str = str.replace(/ì|í|ị|ỉ|ĩ/g, "i");
  str = str.replace(/ò|ó|ọ|ỏ|õ|ô|ồ|ố|ộ|ổ|ỗ|ơ|ờ|ớ|ợ|ở|ỡ/g, "o");
  str = str.replace(/ù|ú|ụ|ủ|ũ|ư|ừ|ứ|ự|ử|ữ/g, "u");
  str = str.replace(/ỳ|ý|ỵ|ỷ|ỹ/g, "y");
  str = str.replace(/đ/g, "d");
  str = str.replace(/!|@|%|\^|\*|\(|\)|\+|\=|\<|\>|\?|\/|,|\.|\:|\;|\'|\"|\&|\#|\[|\]|~|\$|_|`|-|{|}|\||\\/g, " ");
  str = str.replace(/ + /g, " ");
  str = str.trim();
  return str;
};

/**
 * Loại bỏ thẻ <a> trong các cột chỉ định của danh sách (mutate trực tiếp)
 * @param {Array<Object>} lst - Mảng objects cần xử lý
 * @param {Array<string>} col - Danh sách tên cột cần loại HTML
 * @returns {Array<Object>} Mảng đã xử lý (cùng reference)
 */
export const remove_html = (lst, col) => {
  for (let i = 0; i < lst.length; i++) {
    for (let j = 0; j < col.length; j++) {
      if (!check_is_null_or_blank(lst[i][col[j]])) {
        if (typeof lst[i][col[j]] === "string") {
          if (lst[i][col[j]].includes("<a")) {
            lst[i][col[j]] = remove_a_tag(lst[i][col[j]]);
          }
        }
      }
    }
  }
  return lst;
};

/**
 * Kiểm tra giá trị null, undefined, rỗng, hoặc object/array trống
 * @param {*} value - Giá trị cần kiểm tra
 * @returns {boolean} true nếu value là null/undefined/""/[]/{}
 * @example
 * check_is_null_or_blank(null)  → true
 * check_is_null_or_blank("")    → true
 * check_is_null_or_blank([])    → true
 * check_is_null_or_blank({})    → true
 * check_is_null_or_blank("abc") → false
 */
export const check_is_null_or_blank = (value) => {
  if (value == null) {
    return true;
  }
  let to_return = typeof value === "undefined" || value === "undefined" || value === undefined || value === "" || value == {};
  if (typeof value === "object") {
    if (value.length == 0) {
      to_return = true;
    }
    if (Object.keys(value).length === 0) {
      to_return = true;
    }
  }
  return to_return;
};

/**
 * Kiểm tra giá trị bằng 0 (bao gồm cả string "0", "0.00")
 * @param {*} value - Giá trị cần kiểm tra
 * @returns {boolean} true nếu value là 0/"0"/"0.00"/undefined
 */
export const check_is_zero = (value) => {
  if (isNaN(value)) {
    return false;
  }
  return typeof value === "undefined" || value === "0" || value === "0.00" || value === 0 || value == 0;
};

/**
 * Cuộn trang lên đầu (smooth scroll)
 */
export const move_to_top = () => {
  window.scrollTo({
    top: 0,
    behavior: "smooth",
  });
};

/**
 * Chuyển trang bằng Vue Router
 * @param {string} page - Đường dẫn trang (vd: "/master/branch")
 * @param {Object|string} [query=""] - Query params (vd: { id: 123 })
 */
export const go_to_page = (page, query = "") => {
  const router = useRouter();
  if (query === "") {
    router.push({ path: page });
  } else {
    router.push({ path: page, query: query });
  }
};

/**
 * Quay lại trang trước. Nếu không có history → về page chỉ định hoặc "/"
 * @param {string} [page] - Trang fallback nếu không có history
 */
export const go_back = (page) => {
  const router = useRouter();
  if (window.history.length > 1) {
    router.back(); // Go back to the previous page
  } else {
    if (check_is_null_or_blank(page)) {
      go_to_page("/");
    } else {
      go_to_page(page);
    }
  }
};

/**
 * Tạm dừng thực thi trong khoảng thời gian chỉ định
 * @param {number} ms - Thời gian chờ (milliseconds)
 * @returns {Promise<void>}
 * @example await sleep(1000) // chờ 1 giây
 */
export const sleep = (ms) => {
  return new Promise((resolve) => setTimeout(resolve, ms));
};

import { message } from "ant-design-vue";
/**
 * Hiển thị thông báo toast (Ant Design Vue message)
 * @param {"success"|"error"|"warning"|"info"|"loading"} type - Loại thông báo
 * @param {string} content - Nội dung hiển thị
 * @param {number} [duration=3] - Thời gian hiển thị (giây)
 * @example show_message("success", "Lưu thành công!")
 * @example show_message("error", "Có lỗi xảy ra", 5)
 */
export const show_message = (type, content, duration = 3) => {
  message[type]({
    content: content,
    duration: duration,
  });
};

/**
 * Chuyển đổi mảng object thành format dropdown {value, label}
 * Label tự động dịch qua hàm t().
 * @param {Array<Object>} lst - Mảng dữ liệu gốc
 * @param {string} value_col - Tên cột làm value
 * @param {string} label_col - Tên cột làm label
 * @returns {Array<{value: *, label: string}>} Mảng dropdown options
 * @example
 * convertToDropdownValue([{code: "VN", name: "Vietnam"}], "code", "name")
 * → [{value: "VN", label: "Vietnam"}]
 */
export const convertToDropdownValue = (lst, value_col, label_col) => {
  let to_return = lst.map((obj) => {
    return {
      value: obj[value_col],
      label: t(obj[label_col]),
    };
  });
  return to_return;
};

/**
 * Chuyển mảng objects thành object key-value (lookup map)
 * @param {Array<Object>} lst - Mảng dữ liệu gốc
 * @param {string} key_col - Tên cột làm key
 * @param {string} value_col - Tên cột làm value
 * @returns {Object} Object dạng { [key]: value }
 * @example
 * convertListToObject([{id: 1, name: "A"}, {id: 2, name: "B"}], "id", "name")
 * → { 1: "A", 2: "B" }
 */
export const convertListToObject = (lst, key_col, value_col) => {
  let to_return = {};
  lst.map((obj) => {
    to_return[obj[key_col]] = obj[value_col];
  });
  return to_return;
};

/**
 * Trích xuất 1 field từ mảng objects thành mảng giá trị (pluck)
 * @param {Array<Object>} lst - Mảng dữ liệu gốc
 * @param {string} key_col - Tên cột cần trích
 * @returns {Array} Mảng giá trị của field đó
 * @example
 * convertListToListOfField([{id: 1, name: "A"}, {id: 2, name: "B"}], "name")
 * → ["A", "B"]
 */
export const convertListToListOfField = (lst, key_col) => {
  let to_return = [];
  lst.map((obj) => {
    to_return.push(obj[key_col]);
  });
  return to_return;
};
/**
 * Sắp xếp mảng dropdown theo value tăng dần (parse int)
 * @param {Array<{value: string|number}>} list - Mảng dropdown options
 * @returns {Array<{value: string|number}>} Mảng đã sắp xếp
 */
export function sortListByValueAsc(list) {
  return list.sort((a, b) => {
    const aValue = parseInt(a.value);
    const bValue = parseInt(b.value);
    return aValue - bValue;
  });
}
