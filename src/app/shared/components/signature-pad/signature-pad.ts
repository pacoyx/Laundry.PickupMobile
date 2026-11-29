import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  input,
  output,
  signal,
  viewChild
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

@Component({
  selector: 'app-signature-pad',
  standalone: true,
  imports: [MatButtonModule, MatIconModule, MatProgressSpinnerModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="pad-wrapper">
      <canvas
        #canvas
        class="pad"
        (pointerdown)="startStroke($event)"
        (pointermove)="moveStroke($event)"
        (pointerup)="endStroke()"
        (pointerleave)="endStroke()"
        (pointercancel)="endStroke()"
      ></canvas>
      @if (isEmpty()) {
        <p class="hint">Firme dentro del recuadro</p>
      }
    </div>
    <div class="actions">
      <button mat-stroked-button type="button" [disabled]="saving()" (click)="clear()">
        <mat-icon>backspace</mat-icon>
        Limpiar
      </button>
      <button mat-flat-button color="primary" type="button" [disabled]="isEmpty() || saving()" (click)="save()">
        @if (saving()) {
          <mat-spinner diameter="20" class="btn-spinner" />
        } @else {
          <mat-icon>{{ saved() ? 'done_all' : 'check' }}</mat-icon>
        }
        {{ saving() ? 'Guardando...' : saved() ? 'Firma guardada' : 'Guardar firma' }}
      </button>
    </div>
  `,
  styles: `
    .pad-wrapper {
      position: relative;
      border: 2px dashed var(--mat-sys-outline-variant, #c4c7c5);
      border-radius: 12px;
      overflow: hidden;
      background: #fff;
      touch-action: none;
    }
    .pad {
      width: 100%;
      height: 260px;
      display: block;
      touch-action: none;
    }
    .hint {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      color: #9aa0a6;
      pointer-events: none;
      margin: 0;
      font-size: 14px;
    }
    .actions {
      display: flex;
      gap: 12px;
      margin-top: 12px;
    }
    .actions button {
      flex: 1;
      min-height: 48px;
    }
    .btn-spinner {
      display: inline-block;
      vertical-align: middle;
      margin-right: 8px;
    }
  `
})
export class SignaturePad implements AfterViewInit {
  private readonly canvasRef = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private context!: CanvasRenderingContext2D;
  private drawing = false;
  private hasStrokes = false;

  readonly isEmpty = signal(true);
  /** El padre indica que la firma se está subiendo (muestra loading y bloquea el botón). */
  readonly saving = input(false);
  /** El padre indica que la firma actual ya quedó guardada. */
  readonly saved = input(false);
  readonly signatureSaved = output<File>();
  /** Se emite cuando el usuario vuelve a dibujar o limpia, para invalidar el estado "guardada". */
  readonly signatureChanged = output<void>();

  ngAfterViewInit(): void {
    const canvas = this.canvasRef().nativeElement;
    const ratio = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * ratio;
    canvas.height = rect.height * ratio;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#1a1a1a';
    this.context = ctx;
  }

  startStroke(event: PointerEvent): void {
    if (this.saving()) {
      return;
    }
    this.drawing = true;
    this.signatureChanged.emit();
    const { x, y } = this.toCanvasPoint(event);
    this.context.beginPath();
    this.context.moveTo(x, y);
  }

  moveStroke(event: PointerEvent): void {
    if (!this.drawing) {
      return;
    }
    const { x, y } = this.toCanvasPoint(event);
    this.context.lineTo(x, y);
    this.context.stroke();
    this.hasStrokes = true;
    this.isEmpty.set(false);
  }

  endStroke(): void {
    this.drawing = false;
  }

  clear(): void {
    const canvas = this.canvasRef().nativeElement;
    this.context.clearRect(0, 0, canvas.width, canvas.height);
    this.hasStrokes = false;
    this.isEmpty.set(true);
    this.signatureChanged.emit();
  }

  save(): void {
    if (!this.hasStrokes || this.saving()) {
      return;
    }
    const canvas = this.canvasRef().nativeElement;
    canvas.toBlob((blob) => {
      if (blob) {
        const file = new File([blob], `firma-${Date.now()}.png`, { type: 'image/png' });
        this.signatureSaved.emit(file);
      }
    }, 'image/png');
  }

  private toCanvasPoint(event: PointerEvent): { x: number; y: number } {
    const canvas = this.canvasRef().nativeElement;
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }
}
