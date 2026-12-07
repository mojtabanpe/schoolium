import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { toLatinDigits } from '@schoolium/numerals';

interface IranPayamakResponse {
  status?: string;
  data?: unknown;
  messages?: string;
}

@Injectable()
export class IranPayamakService {
  private readonly endpoint = 'https://api.iranpayamak.com/ws/v1/sms/simple';
  private readonly patternEndpoint = 'https://api.iranpayamak.com/ws/v1/sms/pattern';

  constructor(private readonly config: ConfigService) {}

  isConfigured() {
    return Boolean(this.apiKey && this.lineNumber);
  }

  /**
   * Whether a login code can be sent. A service line (خط خدماتی) may only send text
   * the provider has approved as a pattern, so without `FARAZ_SMS_OTP_PATTERN_CODE`
   * the free-text `send` below is refused by the operator for anything that looks
   * like a code. A dedicated line (خط اختصاصی) has no such rule, which is why this
   * falls back to the plain send rather than refusing outright — see `sendOtp`.
   */
  isOtpConfigured() {
    return this.isConfigured();
  }

  async send(destination: string, text: string) {
    destination = toLatinDigits(destination);
    const apiKey = this.apiKey;
    const lineNumber = this.lineNumber;
    if (!apiKey || !lineNumber) {
      throw new Error(
        'FARAZ_SMS_API_KEY و FARAZ_SMS_LINE_NUMBER باید تنظیم شوند',
      );
    }

    const response = await fetch(this.endpoint, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Api-Key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text,
        line_number: lineNumber,
        recipients: [destination],
        number_format: 'english',
        schedule: null,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    const payload = (await response
      .json()
      .catch(() => ({}))) as IranPayamakResponse;
    if (!response.ok || payload.status !== 'success') {
      throw new Error(
        payload.messages ||
          `IranPayamak request failed with HTTP ${response.status}`,
      );
    }
    return payload.data;
  }

  /**
   * Send a login code. With a pattern configured the approved template is used, with
   * the code as its one variable; otherwise the code goes out as free text, which
   * works on a dedicated line and is what a school without an approved pattern has.
   *
   * The pattern's variable is named by `FARAZ_SMS_OTP_PATTERN_VARIABLE` (default
   * `code`), because the panel lets the school call it whatever it likes and a
   * mismatch is answered with «فیلد X باید ارسال شود».
   */
  async sendOtp(destination: string, code: string) {
    const pattern = this.otpPatternCode;
    if (!pattern) {
      return this.send(destination, `کد ورود شما به پنل اسکولیوم: ${code}`);
    }
    return this.sendPattern(destination, pattern, {
      [this.config.get<string>('FARAZ_SMS_OTP_PATTERN_VARIABLE')?.trim() || 'code']: code,
    });
  }

  /** `POST /ws/v1/sms/pattern` — the provider's approved-template send. */
  async sendPattern(destination: string, patternCode: string, attributes: Record<string, string>) {
    destination = toLatinDigits(destination);
    const apiKey = this.apiKey;
    const lineNumber = this.lineNumber;
    if (!apiKey || !lineNumber) {
      throw new Error('FARAZ_SMS_API_KEY و FARAZ_SMS_LINE_NUMBER باید تنظیم شوند');
    }

    const response = await fetch(this.patternEndpoint, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Api-Key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        code: patternCode,
        attributes,
        recipient: destination,
        line_number: lineNumber,
        number_format: 'english',
        schedule: null,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    const payload = (await response.json().catch(() => ({}))) as IranPayamakResponse;
    // A pattern send answers 201, not 200, so `response.ok` is what decides here.
    if (!response.ok || (payload.status && payload.status !== 'success')) {
      throw new Error(payload.messages || `IranPayamak pattern request failed with HTTP ${response.status}`);
    }
    return payload.data;
  }

  private get otpPatternCode() {
    return this.config.get<string>('FARAZ_SMS_OTP_PATTERN_CODE')?.trim() || null;
  }

  private get apiKey() {
    return this.config.get<string>('FARAZ_SMS_API_KEY')?.trim();
  }

  /**
   * The sender line, folded to ASCII digits.
   *
   * It is copied out of the provider's own panel, which renders it in Persian digits,
   * so `۲۰۰۰۲۱۷۸۵۸۴۴۷۵` is what a correct paste looks like — and the gateway would
   * refuse it. Folding here rather than asking for a different paste: nothing about
   * the value is opaque (unlike a key, which `NormalizeDigitsPipe` leaves alone), the
   * two spellings mean the same line, and the failure it causes is invisible until a
   * message does not arrive.
   */
  private get lineNumber() {
    const raw = this.config.get<string>('FARAZ_SMS_LINE_NUMBER')?.trim();
    return raw ? toLatinDigits(raw) : raw;
  }
}
