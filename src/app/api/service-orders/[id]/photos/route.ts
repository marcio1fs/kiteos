import { NextRequest, NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import { db } from '@/lib/db';
import { requireAuth } from '@/lib/auth';
import { parsePhotos, MAX_FOTOS_OS, MAX_FOTO_CHARS } from '@/lib/os/os-helpers';

// Fotos da OS (data URLs comprimidas no cliente, mesmo padrão do logo da oficina).
// POST adiciona uma foto; DELETE remove pelo índice. Máx. MAX_FOTOS_OS por OS.

type LoadOsResult =
  | { error: { message: string; status: number } }
  | { os: { id: string; officeId: string; status: string; photos: string | null } };

async function loadOs(request: NextRequest, id: string): Promise<LoadOsResult> {
  const auth = await requireAuth(request);
  if (!auth.payload) return { error: auth.error };
  const os = await db.serviceOrder.findFirst({
    where: { id, deleted: false },
    select: { id: true, officeId: true, status: true, photos: true },
  });
  if (!os) return { error: { message: 'Ordem de serviço não encontrada', status: 404 } };
  if (os.officeId !== auth.payload.officeId) return { error: { message: 'Acesso negado', status: 403 } };
  return { os };
}

// POST /api/service-orders/[id]/photos - Adiciona uma foto { photo: "data:image/..." }
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const loaded = await loadOs(request, id);
    if ('error' in loaded) {
      return NextResponse.json({ success: false, error: loaded.error.message }, { status: loaded.error.status });
    }
    const { os } = loaded;

    if (os.status === 'CANCELADA') {
      return NextResponse.json({ success: false, error: 'OS cancelada não aceita fotos' }, { status: 422 });
    }

    const body = await request.json().catch(() => ({}));
    const photo: unknown = body?.photo;
    if (typeof photo !== 'string' || !photo.startsWith('data:image/')) {
      return NextResponse.json({ success: false, error: 'Foto inválida (esperado data URL de imagem)' }, { status: 400 });
    }
    if (photo.length > MAX_FOTO_CHARS) {
      return NextResponse.json({ success: false, error: 'Foto muito grande — envie uma imagem menor' }, { status: 422 });
    }

    const photos = parsePhotos(os.photos);
    if (photos.length >= MAX_FOTOS_OS) {
      return NextResponse.json({ success: false, error: `Limite de ${MAX_FOTOS_OS} fotos por OS` }, { status: 422 });
    }

    photos.push(photo);
    await db.serviceOrder.update({
      where: { id: os.id },
      data: { photos: JSON.stringify(photos) },
    });

    return NextResponse.json({ success: true, data: { photos } });
  } catch (error) {
    logger.error('Error adding OS photo:', { error: error instanceof Error ? error.message : String(error) });
    return NextResponse.json({ success: false, error: 'Erro ao adicionar a foto' }, { status: 500 });
  }
}

// DELETE /api/service-orders/[id]/photos - Remove a foto do índice { index }
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const loaded = await loadOs(request, id);
    if ('error' in loaded) {
      return NextResponse.json({ success: false, error: loaded.error.message }, { status: loaded.error.status });
    }
    const { os } = loaded;

    const body = await request.json().catch(() => ({}));
    const index = Number(body?.index);
    const photos = parsePhotos(os.photos);
    if (!Number.isInteger(index) || index < 0 || index >= photos.length) {
      return NextResponse.json({ success: false, error: 'Índice de foto inválido' }, { status: 400 });
    }

    photos.splice(index, 1);
    await db.serviceOrder.update({
      where: { id: os.id },
      data: { photos: photos.length ? JSON.stringify(photos) : null },
    });

    return NextResponse.json({ success: true, data: { photos } });
  } catch (error) {
    logger.error('Error removing OS photo:', { error: error instanceof Error ? error.message : String(error) });
    return NextResponse.json({ success: false, error: 'Erro ao remover a foto' }, { status: 500 });
  }
}
