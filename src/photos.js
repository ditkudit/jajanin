export async function resizePhoto(file, edge = 920, limit = 900000) {
  if (file.size > 10000000) throw Error('Ukuran maksimum foto 10 MB.')
  const image = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, edge / Math.max(image.width, image.height))
    canvas.width = image.width * scale
    canvas.height = image.height * scale
    if (Math.min(canvas.width, canvas.height) < 32) throw Error('Foto terlalu kecil.')
    const ctx = canvas.getContext('2d', { alpha: false })
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    const photo = canvas.toDataURL('image/webp', 0.8)
    if (!photo.startsWith('data:image/webp;') || photo.length >= limit)
      throw Error('Foto terlalu besar atau browser belum mendukung WebP.')
    return photo
  } finally {
    image.close()
  }
}
