// Prints a VietQR transfer payload and renders it as a QR code in the terminal, for checking with a
// banking app. Rendering is local (qrcode package): the payload is never sent to a third-party service.
//
// Usage: npm run demo:vietqr -- "<bank name>" "<account number>"
// Without arguments it uses the sample account, which is not a real account.
import QRCode from 'qrcode';
import { buildVietQrPayload } from '../src/utils/vietqr';

const SAMPLE_BANK = 'Vietcombank - CN TP.HCM';
const SAMPLE_ACCOUNT = '0071 0012 34567';

const [bankArg, accountArg] = process.argv.slice(2);
const bank = bankArg || SAMPLE_BANK;
const account = accountArg || SAMPLE_ACCOUNT;

const payload = buildVietQrPayload(bank, account);
if (!payload) {
  console.error(`Không tạo được mã VietQR cho "${bank}" / "${account}" (ngân hàng chưa hỗ trợ hoặc số tài khoản sai).`);
  process.exit(1);
}

if (!accountArg) console.log('QR mẫu, không dùng để chuyển khoản.\n');
console.log('VietQR payload:');
console.log(payload);
console.log();
console.log(await QRCode.toString(payload, { type: 'terminal', small: true, errorCorrectionLevel: 'M' }));
