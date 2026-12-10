import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import ShellToastStack from '@/components/dashboard/ShellToast';
import ShellConfirmModal from '@/components/dashboard/ShellConfirmModal';

afterEach(() => {
  cleanup();
});

describe('ShellToastStack', () => {
  it('renders nothing when there are no toasts', () => {
    const { container } = render(<ShellToastStack toasts={[]} onDismiss={() => {}} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders status and alert toasts and invokes onDismiss', () => {
    const onDismiss = vi.fn();
    render(
      <ShellToastStack
        toasts={[
          { id: 1, kind: 'ok', text: 'Dominio guardado' },
          { id: 2, kind: 'error', text: 'Fallo al guardar' },
        ]}
        onDismiss={onDismiss}
      />
    );

    expect(screen.getByRole('status').textContent).toContain('Dominio guardado');
    expect(screen.getByRole('alert').textContent).toContain('Fallo al guardar');

    const closeButtons = screen.getAllByRole('button', { name: 'Cerrar notificación' });
    fireEvent.click(closeButtons[1]);
    expect(onDismiss).toHaveBeenCalledWith(2);
  });
});

describe('ShellConfirmModal', () => {
  it('renders nothing when closed', () => {
    const { container } = render(
      <ShellConfirmModal
        isOpen={false}
        title="Confirmar acción"
        message="Mensaje"
        onConfirm={() => {}}
        onCancel={() => {}}
      />
    );
    expect(container.firstChild).toBeNull();
  });

  it('fires onConfirm and onCancel and disables buttons while busy', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    const { rerender } = render(
      <ShellConfirmModal
        isOpen
        title="Cancelar sincronización"
        message="¿Detener la sincronización actual?"
        confirmLabel="Detener"
        cancelLabel="Volver"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    );

    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
    expect(onCancel).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Detener' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);

    rerender(
      <ShellConfirmModal
        isOpen
        busy
        title="Cancelar sincronización"
        message="¿Detener la sincronización actual?"
        confirmLabel="Detener"
        cancelLabel="Volver"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    );

    expect((screen.getByRole('button', { name: 'Volver' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Procesando…' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('requires both countdown completion and typed phrase before enabling confirm', () => {
    vi.useFakeTimers();
    const onConfirm = vi.fn();

    try {
      render(
        <ShellConfirmModal
          isOpen
          title="¿Cambiar a Gestor Web Interno?"
          message="Confirmación de cambio"
          warningText="No podrás volver sin vaciar primero el catálogo."
          requireText="ACTIVAR GESTOR WEB"
          countdownSeconds={3}
          confirmLabel="Activar Gestor Web"
          onConfirm={onConfirm}
          onCancel={() => {}}
        />
      );

      // Botón deshabilitado durante la cuenta regresiva
      const btnInitial = screen.getByRole('button', { name: 'Activar Gestor Web (3s)' }) as HTMLButtonElement;
      expect(btnInitial.disabled).toBe(true);

      // Escribir la frase aún no lo habilita si falta tiempo
      const input = screen.getByPlaceholderText('ACTIVAR GESTOR WEB');
      fireEvent.change(input, { target: { value: 'activar gestor web' } });
      expect((screen.getByRole('button', { name: 'Activar Gestor Web (3s)' }) as HTMLButtonElement).disabled).toBe(true);

      // Avanzar los 3 segundos de espera
      act(() => {
        vi.advanceTimersByTime(3000);
      });

      const btnReady = screen.getByRole('button', { name: 'Activar Gestor Web' }) as HTMLButtonElement;
      expect(btnReady.disabled).toBe(false);

      // Si borra la frase, se vuelve a bloquear
      fireEvent.change(input, { target: { value: 'activar' } });
      expect(btnReady.disabled).toBe(true);

      // Al escribirla bien y hacer clic, dispara onConfirm
      fireEvent.change(input, { target: { value: 'ACTIVAR GESTOR WEB' } });
      expect(btnReady.disabled).toBe(false);
      fireEvent.click(btnReady);
      expect(onConfirm).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
