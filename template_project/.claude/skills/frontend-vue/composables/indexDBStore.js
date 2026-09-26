/**
 * @file indexDBStore.js
 * @description IndexedDB wrapper — lưu trữ dữ liệu offline trên trình duyệt.
 * Dùng cho cache master data lớn (air_code, cost_center, ...) để giảm API call.
 *
 * Cách dùng:
 *   1. createStoreIDB(storageName) → Khởi tạo/mở DB
 *   2. addDataIDB(storageName, data) → Lưu data (clear cũ trước khi ghi mới)
 *   3. getDataIDB(storageName) → Đọc data đã lưu
 *
 * DB Name: "eplanning", Version: 1
 * Mỗi storage trong storage_list tương ứng 1 objectStore trong IndexedDB.
 */

/**
 * Reactive state quản lý IndexedDB
 * @property {IDBDatabase|string} db - Instance DB hiện tại
 * @property {string} DB_NAME - Tên database ("eplanning")
 * @property {number} DB_VERSION - Version database
 * @property {Array<string>} storage_list - Danh sách objectStore được tạo tự động
 */
export const db_state = reactive({
    db: '',
    DB_NAME: 'eplanning',
    DB_VERSION: 1,
    storage_list: ["air_code_list", "cost_center_list", "internal_order_list", "cost_element_list", "maintenanceTaskList", "buyer_list"],
});

/**
 * Mở/khởi tạo IndexedDB. Tự tạo tất cả objectStore trong storage_list nếu chưa có.
 * @param {string} storage - Tên objectStore (phải nằm trong db_state.storage_list)
 * @returns {Promise<IDBDatabase>} Instance database đã sẵn sàng
 */
export const createStoreIDB = async (storage) => {
    return new Promise((resolve, reject) => {
        let request = window.indexedDB.open(db_state.DB_NAME, db_state.DB_VERSION);
        
        request.onerror = e => {
            console.log('Error opening db', e);
            reject('Error');
        };

        request.onsuccess = e => {
            let db = e.target.result;
            resolve(db);
        };

        request.onupgradeneeded = e => {
            let db = e.target.result;
            // Check if the object store already exists
            db_state.storage_list.forEach(storage => {
                if (!db.objectStoreNames.contains(storage)) {
                    db.createObjectStore(storage, { autoIncrement: true, keyPath: 'id' });
                }
            });
            resolve(db);
        };
        
	});
};


/**
 * Lưu data vào IndexedDB (clear toàn bộ data cũ trước khi ghi mới).
 * Nếu gặp lỗi → xóa DB và tạo lại.
 * @param {string} storage - Tên objectStore
 * @param {Object} [data] - Data cần lưu (1 object). Nếu null → chỉ clear store.
 * @returns {Promise<void>}
 * @example await addDataIDB("air_code_list", { id: 1, data: [...] })
 */
export const addDataIDB = async (storage, data) => {
    const db = await createStoreIDB(storage);
    return new Promise((resolve, reject) => {
        try{
            let transaction = db.transaction([storage], 'readwrite');
            // C80-16: transaction abort must settle the outer promise.
            transaction.onerror = () => {
                reject('Error writing to object store (transaction failed)');
            };
            let objectStore = transaction.objectStore(storage);
            let clearRequest = objectStore.clear();

            clearRequest.onsuccess = () => {
                if (data) {
                    let putRequest = objectStore.put(data);
                    putRequest.onsuccess = () => {
                        resolve();
                    };
                    putRequest.onerror = () => {
                        reject('Error adding data to object store');
                    };
                } else {
                    resolve(); // Resolve immediately if no data is provided
                }
            }
            clearRequest.onerror = () => {
                reject('Error clearing object store');
            };
        } catch (e) {
            window.indexedDB.deleteDatabase(db_state.DB_NAME);
            createStoreIDB(storage);
            reject(e); // C80-16: never leave the await hanging
        }
        
    });
};



/**
 * Đọc data từ IndexedDB. Trả về phần tử đầu tiên trong store.
 * @param {string} storage - Tên objectStore
 * @returns {Promise<Object|undefined>} Data đã lưu hoặc undefined
 * @example const cached = await getDataIDB("air_code_list")
 */
export const getDataIDB = async (storage) => {
    const db = await createStoreIDB(storage);
    return new Promise((resolve, reject) => {
        try {
            if (!db.objectStoreNames.contains(storage)) {
                resolve([]);
                return;
            }
            let trans = db.transaction([storage],'readonly');
            let store = trans.objectStore(storage);
            let to_return = [];

            trans.oncomplete = e => {
                resolve(to_return[0]);
            };
            // C80-15: a failed transaction/cursor must settle the promise —
            // previously the outer await hung forever.
            trans.onerror = () => {
                resolve([]);
            };
            trans.onabort = () => {
                resolve([]);
            };

            const cursorRequest = store.openCursor();
            cursorRequest.onsuccess = e => {
                let cursor = e.target.result;
                if (cursor) {
                    to_return.push(cursor.value)
                    cursor.continue();
                }
            };
            cursorRequest.onerror = () => {
                resolve(to_return[0] ?? []);
            };
        } catch (e) {
            window.indexedDB.deleteDatabase(db_state.DB_NAME);
            createStoreIDB(storage);
            resolve([]); // C80-15: never leave the await hanging
        }
	});
};




