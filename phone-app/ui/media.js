import { fitSize, needsResize, jpegName, JPEG_QUALITY, MAX_SIDE } from './image-math.js';

async function bytesOf(blob) {
  return new Uint8Array(await blob.arrayBuffer());
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('canvas export failed'))), type, quality);
  });
}

export async function resizeImage(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    if (!needsResize(file.type, bitmap.width, bitmap.height)) return null;
    const size = fitSize(bitmap.width, bitmap.height, MAX_SIDE);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    return await canvasToBlob(canvas, 'image/jpeg', JPEG_QUALITY);
  } finally {
    if (bitmap.close) bitmap.close();
  }
}

function extOf(name) {
  const m = /(\.[A-Za-z0-9]{1,8})$/.exec(name || '');
  return m ? m[1] : '';
}

export async function fileToAttachment(file, { photoBase = '' } = {}) {
  if (/^image\//i.test(file.type || '')) {
    let blob = null;
    try {
      blob = await resizeImage(file);
    } catch {
      blob = null;
    }
    if (blob) return { name: photoBase ? photoBase + '.jpg' : jpegName(file.name), mime: 'image/jpeg', bytes: await bytesOf(blob), resized: true };
  }
  const isImage = /^image\//i.test(file.type || '');
  const name = photoBase && isImage ? photoBase + (extOf(file.name) || '.jpg') : file.name || 'file';
  return { name, mime: file.type || '', bytes: await bytesOf(file), resized: false };
}
