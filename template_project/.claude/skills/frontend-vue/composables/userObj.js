/**
 * @file userObj.js
 * @description Các hàm truy vấn thông tin nhân viên và gửi notification.
 * Dữ liệu từ table "nhanvien" (nhân viên).
 *
 * @requires request - từ useRequest.js
 * @requires get_schema - từ state.js
 * @requires dayjs - từ utils.js
 */

/**
 * Lấy toàn bộ thông tin nhân viên theo username
 * @param {string} manhanvien - Username (mã nhân viên)
 * @returns {Promise<Object>} Object nhân viên hoặc {} nếu không tìm thấy
 * @example const user = await getUserObjByUsername("nguyenvana")
 */
export const getUserObjByUsername = async (manhanvien) => {
    let to_return = {};
    let data = {
      schema: get_schema(),
      table: "nhanvien",
      conditions: JSON.stringify({ username: manhanvien }),
    };
    const resp = await request("/select", data, "get");
    if (resp.length > 0) {
        to_return = resp[0];
    }
    return to_return;
  };

/**
 * Lấy mã sales supervisor của nhân viên
 * @param {string} manhanvien - Username
 * @returns {Promise<string>} Mã salesup hoặc "" nếu không tìm thấy
 */
export const getSalesupByUsername = async (manhanvien) => {
  let masalesup = "";
  let data = {
    schema: get_schema(),
    table: "nhanvien",
    columns: ["masalesup"],
    conditions: JSON.stringify({ username: manhanvien }),
  };
  const resp = await request("/select", data, "get");
  if (resp.length > 0) {
    masalesup = resp[0].masalesup;
  }
  return masalesup;
};

/**
 * Lấy tên đầy đủ nhân viên theo username
 * @param {string} manhanvien - Username
 * @returns {Promise<string>} Tên nhân viên hoặc "" nếu không tìm thấy
 */
export const getFullnameByUsername = async (manhanvien) => {
    let tennhanvien = "";
    let data = {
      schema: get_schema(),
      table: "nhanvien",
      columns: ["tennhanvien"],
      conditions: JSON.stringify({ username: manhanvien }),
    };
    const resp = await request("/select", data, "get");
    if (resp.length > 0) {
        tennhanvien = resp[0].tennhanvien;
    }
    return tennhanvien;
  };

  /**
   * Gửi push notification đến user qua cả Android và iOS.
   * Tự lấy danh sách token thiết bị, gửi noti, và lưu lịch sử vào DB.
   * @param {string} username - Username người nhận
   * @param {Object} [data={}] - Nội dung notification
   * @param {string} data.title - Tiêu đề notification
   * @param {string} data.message - Nội dung notification
   * @example await sendNotiToUser("nguyenvana", { title: "Thông báo", message: "Bạn có agreement mới" })
   */
  export const sendNotiToUser = async (username, data = {}) => {
    let noti_send = data;
    let notiobj = await get_noti_token_list(username);
    const android_list = notiobj.android;
    const ios_list = notiobj.ios;
    noti_send['os'] = 'android3';
    noti_send['token'] = android_list;
    requestSendnoti(noti_send);
    noti_send['os'] = 'ios';
    noti_send['token'] = ios_list;
    requestSendnoti(noti_send);
    let to_save_noti = {
      username: username,
      title: data.title,
      message: data.message,
      os: data.os,
      token: data.token,
    }
    saveNotiToServer(to_save_noti);
  };

  /**
   * Lưu lịch sử notification vào DB (table "notification")
   * @param {Object} [data={}] - { username, title, message, os, token }
   * @returns {Promise<Object>}
   */
  export const saveNotiToServer = async (data = {}) => {
    data['send_time'] = dayjs().format("YYYY-MM-DD HH:mm:ss");
    data['schema'] = get_schema();
    data['table'] = 'notification';
    await request("/save", data);
  };