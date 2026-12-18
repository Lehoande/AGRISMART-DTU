const AppError = require('./AppError');

const MAX_ID_IMAGE_BYTES = 5 * 1024 * 1024;

function parseSellerIdentityDocuments(body = {}) {
  const citizenId = typeof body.citizen_id === 'string' ? body.citizen_id.trim() : '';
  const citizenCardDate = typeof body.citizen_card_date === 'string' ? body.citizen_card_date.trim() : '';
  const front = typeof body.id_card_front_url === 'string' ? body.id_card_front_url.trim() : '';
  const back = typeof body.id_card_back_url === 'string' ? body.id_card_back_url.trim() : '';

  if (!/^\d{12}$/.test(citizenId)) throw new AppError(400, 'Số CCCD phải gồm đúng 12 chữ số.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(citizenCardDate)
    || Number.isNaN(Date.parse(`${citizenCardDate}T00:00:00Z`))
    || new Date(`${citizenCardDate}T00:00:00Z`).toISOString().slice(0, 10) !== citizenCardDate
    || citizenCardDate > new Date().toISOString().slice(0, 10)) {
    throw new AppError(400, 'Ngày cấp CCCD không hợp lệ.');
  }

  const validateImage = (value, label) => {
    const match = value.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=\s]+)$/);
    if (!match) throw new AppError(400, `Tệp ${label} phải là ảnh JPEG đã tải lên.`);
    const image = Buffer.from(match[1].replace(/\s+/g, ''), 'base64');
    if (image.length < 12 || image.length > MAX_ID_IMAGE_BYTES || image[0] !== 0xff || image[1] !== 0xd8 || image[2] !== 0xff) {
      throw new AppError(image.length > MAX_ID_IMAGE_BYTES ? 413 : 400, `Ảnh ${label} không hợp lệ hoặc vượt quá 5 MB.`);
    }
    return value;
  };

  if (!front || !back) throw new AppError(400, 'Vui lòng tải lên ảnh rõ cả hai mặt CCCD.');
  return { citizenId, citizenCardDate, idCardFrontUrl: validateImage(front, 'mặt trước CCCD'), idCardBackUrl: validateImage(back, 'mặt sau CCCD') };
}

module.exports = { MAX_ID_IMAGE_BYTES, parseSellerIdentityDocuments };
