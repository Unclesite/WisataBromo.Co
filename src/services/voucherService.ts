export interface VoucherValidationResult {
  valid: boolean;
  code?: string;
  discountAmount?: number;
  message?: string;
}

/**
 * Validates a private admin-issued voucher code securely on the backend.
 * Valid codes and their discount tiers are never stored or bundled in client JS.
 */
export const validateVoucherCode = async (rawCode: string): Promise<VoucherValidationResult> => {
  const cleaned = rawCode.trim();
  if (!cleaned) {
    return {
      valid: false,
      message: 'Masukkan kode voucher terlebih dahulu.'
    };
  }

  try {
    const response = await fetch('/api/vouchers/validate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ code: cleaned }),
    });

    const data: VoucherValidationResult = await response.json().catch(() => ({
      valid: false,
      message: 'Gagal memverifikasi kode voucher.'
    }));

    if (!response.ok || !data.valid) {
      return {
        valid: false,
        message: data.message || 'Kode voucher tidak valid atau tidak terdaftar.'
      };
    }

    return {
      valid: true,
      code: data.code,
      discountAmount: Number(data.discountAmount) || 0
    };
  } catch {
    return {
      valid: false,
      message: 'Gagal menghubungi server verifikasi voucher. Silakan coba lagi.'
    };
  }
};
