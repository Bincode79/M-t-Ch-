// Gemini call shared by the web route /api/smart-parse and the Telegram bot.
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

// Model names drift fast. 'gemini-4-hydrogen' was never in the SDK's model list (only 'gemini-4-argon'
// exists), so the smart-parse call failed upstream and the UI silently fell back to the regex parser.
// Override with GEMINI_MODEL to pin a specific model without touching code.
const GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash';

export function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const SMART_PARSE_SYSTEM_INSTRUCTION = `Bạn là bộ trích xuất dữ liệu nghiệp vụ phòng vé máy bay Việt Nam (AgentDesk).
Nhiệm vụ: Phân tích nội dung đầu vào (tin nhắn chat Zalo/Facebook tiếng Việt tự do, mã GDS Sabre/Amadeus, email xác nhận hãng bay, ảnh chụp màn hình đặt chỗ, ảnh chụp CCCD hoặc Hộ chiếu) và trả về JSON chuẩn theo schema.

Quy tắc trích xuất chính xác:
1. Hãng hàng không (airline):
   - VN / Vietnam Airlines / đầu số 738 -> "VNA"
   - VJ / Vietjet / Vietjet Air / đầu số 978 -> "VJ"
   - QH / 9G / Sun PhuQuoc / Sun PhuQuoc Airways / Bamboo / Bamboo Airways / đầu số 926 -> "QH"
   - VU / Vietravel / Vietravel Airlines / đầu số 954 -> "VU"
   - BL / Pacific / Pacific Airlines / Jetstar / đầu số 550 -> "BL"
   - Nếu không xác định được (vd chỉ chụp CCCD/Hộ chiếu), trả về chuỗi rỗng "".
2. Hành trình & Giờ bay (flight) & Mã đặt chỗ (pnr):
   - Mã đặt chỗ (pnr): chỉ lấy mã booking/PNR của hãng (thường 5-6 ký tự chữ/số). KHÔNG nhầm số hiệu chuyến bay (VN930, VJ132), số hóa đơn (HD-...) hoặc mã giao dịch thanh toán với PNR.
   - Mã sân bay IATA 3 chữ cái viết hoa (HAN, SGN, DAD, CXR, PQC, LPQ, BKK, ICN, NRT, HND, SIN...). Nếu địa điểm có dạng "Tokyo(HND)" hoặc "Hồ Chí Minh(SGN)", mã IATA trong ngoặc là chuẩn; không dùng tên thành phố để đoán sân bay khác (vd Tokyo đã ghi HND thì không đổi thành NRT).
   - Số hiệu chuyến bay có thể dính thời gian bay (vd "VJ8216 giờ+50p"): tách thành flightNo "VJ821" và duration "06 giờ 50 phút".
   - Giờ bay theo định dạng HH:mm (24h). Nếu nguồn ghi sẵn thời gian bay ("6 giờ+50p", "05 giờ 40 phút"), ưu tiên giá trị đó cho duration thay vì tính giờ đến - giờ đi vì chênh múi giờ quốc tế; chỉ tự tính khi không có duration tường minh.
   - Ngày bay: theo chuẩn Việt Nam DD/MM/YYYY (không đảo tháng lên trước ngày). Nếu văn bản viết tắt như "25/12", bổ sung năm hợp lý (năm 2026 hoặc năm gần nhất trong tương lai) theo định dạng "25/12/2026"; ngày khuyết năm của chặng đi không được lấy năm của chặng về.
   - routeType: nếu chỉ chụp CCCD/Hộ chiếu không có hành trình bay, trả về "". Ngược lại trả về "domestic" nếu cả 2 sân bay đều tại Việt Nam (HAN, SGN, DAD, CXR, PQC, HPH, VII, HUI, DLI, VCA, UIH, THD, VDH, VCL, PXU, BMV, TBB, VCS, DIN), ngược lại là "international".
   - Luôn điền "segments": một chiều có 1 phần tử, khứ hồi có 2, nhiều chặng có đủ tất cả chặng theo thứ tự. Mỗi chặng có số hiệu, ngày, giờ đi/đến, mã sân bay, sân bay, hạng ghế và hành lý riêng. Ví dụ VN260 SGN-HAN và VN243 HAN-SGN phải là 2 phần tử. Không gộp chặng, không lấy nhà ga/giờ/ngày của chặng này gán cho chặng kia. "flight" chỉ để tương thích dữ liệu cũ và phải trùng chặng đầu.
  - Nhà ga: chỉ ghi nhà ga khi nguồn ghi rõ và gắn đúng sân bay đó (vd "TP Hồ Chí Minh (T3)" -> sân bay đi Tân Sơn Nhất • Nhà ga T3; "Hà Nội" không có nhà ga thì chỉ ghi "Sân bay Nội Bài"). TUYỆT ĐỐI không sao chép nhà ga của sân bay này sang sân bay khác. Đối với hành trình khứ hồi, ghi đúng terminal của từng chặng vào các trường originDepartureTerminal/originArrivalTerminal/destDepartureTerminal/destArrivalTerminal.
   - Khứ hồi có thể do HAI HÃNG khác nhau khai thác: flightNo, aircraft, cabin, baggageChecked, baggageCarry phải ghi riêng đúng theo từng chặng; "airline" ở cấp ngoài là hãng của chặng đầu tiên.
   - Trong mỗi phần tử segments: originDepartureTerminal là nhà ga của sân bay đi, destArrivalTerminal là nhà ga của sân bay đến (giá trị dạng "T1"); không ghi nếu nguồn không có.
   - Hành lý: nếu nguồn chỉ ghi chung "đã bao gồm hành lý ký gửi" thì để trống trường baggageChecked (hệ thống tự map theo chuẩn hãng); không trả về chữ "Có".
3. Hành khách (passengers):
   - Trích xuất ĐẦY ĐỦ tất cả hành khách nhìn thấy trong văn bản hoặc ảnh theo đúng thứ tự, không gộp tên khách này với số vé/CCCD của khách khác.
   - Họ và tên (name): Bắt buộc chuyển sang CHỮ IN HOA KHÔNG DẤU theo chuẩn vé máy bay quốc tế (vd: "Đỗ Thị Hoè" -> "DO THI HOE", "Nguyễn Văn An" -> "NGUYEN VAN AN").
   - Giới tính (gender): "Nam" hoặc "Nữ" (suy luận từ MR/MS/MRS/Nam/Nữ hoặc ảnh CCCD/Hộ chiếu).
   - dob & passportExpiry: chuẩn DD/MM/YYYY.
   - idNumber: số CCCD/CMND (9-12 chữ số).
   - passportNumber: số hộ chiếu viết hoa.
   - phone: số điện thoại khách (nếu có).
   - ticketNumber: số vé điện tử 13 chữ số tương ứng đúng với từng khách (nếu có).
   - requestedPassengerCount: nếu văn bản nói "đặt 2 vé", "3 khách", "2 người lớn"..., điền tổng số khách tương ứng vào trường này; nếu không rõ, đặt bằng số lượng hành khách tìm được (hoặc 0 nếu không có thông tin khách).
4. Giá vé (pricing):
   - Quy đổi tiếng lóng tiền Việt sang số nguyên VNĐ: "4tr250" / "4.25tr" -> 4250000; "250k" -> 250000; "1.500.000" -> 1500000.
   - totalFare là TỔNG giá vé trọn gói của TẤT CẢ hành khách trong booking (ví dụ dòng "Tổng giá vé: 11,620,000 đ"). adultUnitPrice là đơn giá trọn gói của MỘT người lớn (ví dụ "Người lớn: 4,300,000 đ/khách" hoặc "Giá vé: 4,300,000"). TUYỆT ĐỐI KHÔNG gán totalFare vào adultUnitPrice khi booking có từ 2 khách trở lên.
   - Nếu nguồn chỉ ghi tổng giá vé cả đoàn: điền totalFare, để trống adultUnitPrice, KHÔNG tự chia (hệ thống suy ngược theo cơ cấu khách).
   - Nếu nguồn chỉ ghi đơn giá mỗi khách: điền adultUnitPrice và để trống totalFare, trừ khi nguồn ghi rõ tổng thì điền cả hai.
   - totalFare và adultUnitPrice KHÔNG gồm serviceFee (phí xuất vé/dịch vụ) và không trừ giảm giá.
   - basePrice chỉ dùng khi chỉ xác định được một con số và không rõ là tổng hay đơn giá; không đặt tổng cả đoàn vào basePrice.
   - Nếu có "giảm 250k" -> discountType: "amount", discountVal: 250000. Nếu "giảm 10%" hoặc "giảm 12,5%" -> discountType: "percent", discountVal: 10 (hoặc 12.5).
   - Nếu có phí xuất vé / phí dịch vụ -> serviceFee.
   - Trích xuất cơ cấu số lượng hành khách vào adultCount (người lớn), childCount (trẻ em), infantCount (trẻ sơ sinh) khi đầu vào có ghi rõ (vd: "Vé người lớn x N", "Vé trẻ em x N", "Vé trẻ sơ sinh x N").
   - Chỉ điền các trường thực sự xuất hiện hoặc suy ra chắc chắn từ đầu vào; chuỗi không có thông tin để "". Số không có thông tin để 0.`;

const SMART_PARSE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    documentKind: {
      type: Type.STRING,
      description: 'One of: booking, gds, chat, cccd, passport, unknown',
    },
    airline: {
      type: Type.STRING,
      description: 'VNA, VJ, QH, VU, BL, or empty string if unknown',
    },
    routeType: {
      type: Type.STRING,
      description: 'domestic, international, or empty string',
    },
    pnr: { type: Type.STRING },
    status: { type: Type.STRING },
    timeLimit: { type: Type.STRING },
    requestedPassengerCount: { type: Type.INTEGER },
    flight: {
      type: Type.OBJECT,
      properties: {
        originCity: { type: Type.STRING },
        destCity: { type: Type.STRING },
        originCode: { type: Type.STRING },
        destCode: { type: Type.STRING },
        depTime: { type: Type.STRING },
        arrTime: { type: Type.STRING },
        date: { type: Type.STRING },
        duration: { type: Type.STRING },
        flightNo: { type: Type.STRING },
        originAirport: { type: Type.STRING },
        destAirport: { type: Type.STRING },
        aircraft: { type: Type.STRING },
        cabin: { type: Type.STRING },
        fareLabel: { type: Type.STRING },
        baggageChecked: { type: Type.STRING },
        baggageCarry: { type: Type.STRING },
      },
    },
    segments: {
      type: Type.ARRAY,
      description:
        'Every leg in order: one item for one-way, two for round trip, all items for multi-city.',
      items: {
        type: Type.OBJECT,
        properties: {
          originCity: { type: Type.STRING },
          destCity: { type: Type.STRING },
          originCode: { type: Type.STRING },
          destCode: { type: Type.STRING },
          depTime: { type: Type.STRING },
          arrTime: { type: Type.STRING },
          date: { type: Type.STRING },
          duration: { type: Type.STRING },
          flightNo: { type: Type.STRING },
          originAirport: { type: Type.STRING },
          destAirport: { type: Type.STRING },
          aircraft: { type: Type.STRING },
          cabin: { type: Type.STRING },
          fareLabel: { type: Type.STRING },
          baggageChecked: { type: Type.STRING },
          baggageCarry: { type: Type.STRING },
          originDepartureTerminal: { type: Type.STRING },
          originArrivalTerminal: { type: Type.STRING },
          destDepartureTerminal: { type: Type.STRING },
          destArrivalTerminal: { type: Type.STRING },
        },
      },
    },
    passengers: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          gender: { type: Type.STRING },
          idNumber: { type: Type.STRING },
          passportNumber: { type: Type.STRING },
          passportExpiry: { type: Type.STRING },
          dob: { type: Type.STRING },
          phone: { type: Type.STRING },
          ticketNumber: { type: Type.STRING },
        },
      },
    },
    pricing: {
      type: Type.OBJECT,
      properties: {
        /** Đơn giá trọn gói của một người lớn. */
        adultUnitPrice: { type: Type.INTEGER },
        /** Tổng giá vé trọn gói của cả đoàn, không phải đơn giá. */
        totalFare: { type: Type.INTEGER },
        basePrice: { type: Type.INTEGER },
        serviceFee: { type: Type.INTEGER },
        promoCode: { type: Type.STRING },
        discountType: { type: Type.STRING },
        discountVal: { type: Type.NUMBER },
        adultCount: { type: Type.INTEGER },
        childCount: { type: Type.INTEGER },
        infantCount: { type: Type.INTEGER },
      },
    },
  },
};

export type GeminiParseOutcome =
  | { data: unknown }
  | { error: string; code: string; status: number };

/** Sends text and/or one image to Gemini and returns its JSON, or a Vietnamese error for the user. */
export async function geminiParse(request: {
  text: string;
  image?: { mimeType: string; data: string };
  fallbackAirline?: string;
}): Promise<GeminiParseOutcome> {
  const ai = getGeminiClient();
  if (!ai) {
    return { error: 'Chưa cấu hình GEMINI_API_KEY trong Settings > Secrets.', code: 'MISSING_API_KEY', status: 503 };
  }

  try {
    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    if (request.image) {
      parts.push({ inlineData: { mimeType: request.image.mimeType, data: request.image.data } });
    }

    const fallbackHint = request.fallbackAirline
      ? `Hãng hiện tại đang chọn trên giao diện (chỉ dùng tham khảo nếu nội dung không nêu hãng): ${request.fallbackAirline}.`
      : '';

    const promptText = [
      'Hãy trích xuất toàn bộ thông tin đặt chỗ vé máy bay, hành khách, giá vé từ dữ liệu dưới đây sang JSON.',
      fallbackHint,
      request.text
        ? `Nội dung văn bản:\n"""\n${request.text}\n"""`
        : 'Hãy đọc thông tin trực tiếp từ hình ảnh đính kèm (màn hình đặt vé, CCCD hoặc Hộ chiếu).',
    ]
      .filter(Boolean)
      .join('\n\n');

    parts.push({ text: promptText });

    const thinkingConfig = GEMINI_MODEL.startsWith('gemini-2.5')
      ? { thinkingBudget: 0 }
      : { thinkingLevel: ThinkingLevel.LOW };

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: { parts },
      config: {
        systemInstruction: SMART_PARSE_SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: SMART_PARSE_RESPONSE_SCHEMA,
        thinkingConfig,
      },
    });

    const jsonText = (response.text ?? '').trim();
    if (!jsonText) {
      return { error: 'Mô hình AI không trả về dữ liệu hợp lệ.', code: 'EMPTY_AI_RESPONSE', status: 502 };
    }
    return { data: JSON.parse(jsonText) };
  } catch (err) {
    // Keep upstream details in the server log only; the client gets a Vietnamese message
    const rawMessage = err instanceof Error ? err.message : String(err);
    console.error('Gemini upstream error:', rawMessage);
    const upstreamStatus =
      Number((err as { status?: number })?.status) ||
      Number(/"code":\s*(\d{3})/.exec(rawMessage)?.[1]) ||
      0;
    let message = 'Không thể kết nối dịch vụ AI lúc này. Vui lòng thử lại hoặc nhập thủ công.';
    if (upstreamStatus === 429 || upstreamStatus === 503) {
      message = 'Dịch vụ AI đang quá tải. Vui lòng thử lại sau ít phút hoặc nhập thủ công.';
    } else if (upstreamStatus === 401 || upstreamStatus === 403) {
      message = 'Khóa Gemini API không hợp lệ hoặc chưa được cấp quyền. Vui lòng kiểm tra cấu hình.';
    }
    return { error: message, code: 'GEMINI_UPSTREAM_ERROR', status: 502 };
  }
}
