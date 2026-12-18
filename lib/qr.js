import QRCode from 'qrcode'

/** Build an inline SVG data URL so no second request ever carries a login or pairing credential. */
export async function qrDataUrl(text, { size = 320, errorCorrectionLevel = 'M' } = {}) {
  if (typeof text !== 'string' || !text) throw new Error('QR text is required')
  const svg = await QRCode.toString(text, {
    type: 'svg',
    margin: 1,
    width: size,
    errorCorrectionLevel,
  })
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
}
