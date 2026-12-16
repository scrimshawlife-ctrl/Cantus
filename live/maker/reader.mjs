import { findStaffs } from './staff.mjs';
import { analyzePage } from './heads.mjs';
self.onmessage = ({ data: { gray, w, h } }) => {
    try {
        self.postMessage({ page: analyzePage(findStaffs(gray, w, h)) });
    } catch (error) {
        self.postMessage({ error: error.message });
    }
};
