-- 0002: OTP rate limits per phone and per IP (see AuthService.requestOtp).
ALTER TABLE otp_codes ADD COLUMN IF NOT EXISTS request_ip INET;
CREATE INDEX IF NOT EXISTS otp_codes_ip_time_idx ON otp_codes (request_ip, created_at DESC) WHERE request_ip IS NOT NULL;
