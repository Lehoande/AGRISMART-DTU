const AppError = require('./AppError');

// eslint-disable-next-line no-unused-vars
module.exports = (e, req, res, next) => {
  if (res.headersSent) return next(e);
  const requestId = req.requestId;
  if (e instanceof AppError) return res.status(e.status).json({ message: e.message, details: e.details, request_id: requestId });
  if (e.type === 'entity.too.large') return res.status(413).json({ message: 'Dữ liệu gửi lên vượt quá dung lượng cho phép.', request_id: requestId });
  if (e instanceof SyntaxError && e.status === 400 && Object.hasOwn(e, 'body')) {
    return res.status(400).json({ message: 'Dữ liệu JSON không hợp lệ.', request_id: requestId });
  }
  if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'Dữ liệu đã tồn tại.', request_id: requestId });
  if (e.code === 'ER_NO_REFERENCED_ROW_2' || e.code === 'ER_ROW_IS_REFERENCED_2') {
    return res.status(409).json({ message: 'Không thể lưu thao tác do dữ liệu đang được tham chiếu.', request_id: requestId });
  }
  if (e.code === 'ER_LOCK_DEADLOCK' || e.code === 'ER_LOCK_WAIT_TIMEOUT') {
    return res.status(503).json({ message: 'Hệ thống đang bận, vui lòng thử lại.', request_id: requestId });
  }
  if (e.code === 'ER_CHECK_CONSTRAINT_VIOLATED' || e.code === 'ER_CONSTRAINT_FAILED') {
    return res.status(409).json({ message: 'Dữ liệu không đáp ứng điều kiện lưu.', request_id: requestId });
  }
  if (['ECONNREFUSED', 'ECONNRESET', 'PROTOCOL_CONNECTION_LOST', 'ETIMEDOUT'].includes(e.code)) {
    console.error(`[${requestId || 'no-request-id'}] Database/service connection error: ${e.code}`);
    return res.status(503).json({ message: 'Dịch vụ tạm thời không khả dụng. Vui lòng thử lại.', request_id: requestId });
  }
  console.error(`[${requestId || 'no-request-id'}]`, e);
  return res.status(500).json({
    message: process.env.NODE_ENV === 'production' ? 'Đã xảy ra lỗi máy chủ. Vui lòng thử lại.' : e.message,
    request_id: requestId,
  });
};
