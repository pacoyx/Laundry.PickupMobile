import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { HttpEventType } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MAT_DATE_LOCALE, MatNativeDateModule } from '@angular/material/core';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatStepperModule, MatStepper } from '@angular/material/stepper';

import { AuthService } from '../../core/services/auth.service';
import { CustomersService } from '../../core/services/customers.service';
import { VehiclesService } from '../../core/services/vehicles.service';
import { ServiceItemsService } from '../../core/services/service-items.service';
import { PickupGuidesService } from '../../core/services/pickup-guides.service';
import { GarmentTicketsService } from '../../core/services/garment-tickets.service';
import { NotificationService } from '../../core/services/notification.service';
import { getErrorMessage } from '../../core/utils/error.util';
import {
  CreatePickupGuideRequest,
  CustomerLookup,
  CustomerSiteLookup,
  GarmentTicketPendingItem,
  PickupGuideAttachmentResponse,
  PickupGuideDraft,
  PickupGuideStatus,
  ServiceItemLookup,
  UpdatePickupGuideRequest,
  VehicleLookup
} from '../../core/models/pickup-mobile.models';
import { SignaturePad } from '../../shared/components/signature-pad/signature-pad';
import { PhotoCapture } from '../../shared/components/photo-capture/photo-capture';
import { PickupGuideAttachmentType } from '../../core/models/pickup-mobile.models';
import { AttachmentsService } from '../../core/services/attachments.service';

@Component({
  selector: 'app-pickup-guide-new',
  standalone: true,
  imports: [
    FormsModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatCardModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatNativeDateModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatStepperModule,
    SignaturePad,
    PhotoCapture
  ],
  // Calendario en español y fecha mostrada como dd/mm/aaaa.
  providers: [{ provide: MAT_DATE_LOCALE, useValue: 'es-PE' }],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './new.html',
  styleUrl: './new.scss'
})
export class PickupGuideNew implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly customersService = inject(CustomersService);
  private readonly vehiclesService = inject(VehiclesService);
  private readonly serviceItemsService = inject(ServiceItemsService);
  private readonly pickupGuidesService = inject(PickupGuidesService);
  private readonly garmentTicketsService = inject(GarmentTicketsService);
  private readonly attachmentsService = inject(AttachmentsService);
  private readonly notification = inject(NotificationService);
  readonly auth = inject(AuthService);

  readonly physicalGuidePhotoType = PickupGuideAttachmentType.PhysicalGuidePhoto;

  readonly guideId = signal<number | null>(null);
  readonly loadingInitial = signal(false);
  readonly saving = signal(false);
  readonly readOnlyBlocked = signal(false);
  readonly savingSignature = signal(false);
  readonly signatureUploaded = signal(false);

  readonly vehicles = signal<VehicleLookup[]>([]);
  /** Clientes empresa activos; se cargan una vez y se filtran localmente al escribir. */
  readonly customers = signal<CustomerLookup[]>([]);
  readonly customerSearchTerm = signal('');
  readonly customerOptions = computed(() => {
    const all = this.customers();
    const term = normalizeText(this.customerSearchTerm());
    // Con un cliente ya elegido (el texto es su nombre) se muestra la lista completa para poder cambiarlo.
    const selected = this.draft().customer;
    if (!term || (selected && this.customerSearchTerm() === selected.businessName)) {
      return all;
    }
    return all.filter((c) => normalizeText(c.businessName).includes(term));
  });
  /** Sedes activas del cliente elegido (con sus áreas). */
  readonly customerSites = signal<CustomerSiteLookup[]>([]);
  readonly loadingSites = signal(false);
  /** Cliente al que corresponden las sedes cargadas (o en carga). */
  private sitesCustomerId: number | null = null;
  /** Evita que una respuesta tardía de otro cliente pise las sedes del cliente actual. */
  private sitesRequestSeq = 0;
  readonly siteAreas = computed(() => {
    const siteId = this.draft().customerSiteId;
    return this.customerSites().find((s) => s.id === siteId)?.areas ?? [];
  });
  /** Paso 1 completo: cliente, sucursal y, si el cliente las tiene, sede y área. */
  readonly customerStepValid = computed(() => {
    const d = this.draft();
    if (!d.customer || !d.branchSalesId || this.loadingSites()) {
      return false;
    }
    if (this.customerSites().length > 0 && d.customerSiteId == null) {
      return false;
    }
    return this.siteAreas().length === 0 || d.customerAreaId != null;
  });
  readonly serviceItems = signal<ServiceItemLookup[]>([]);
  readonly attachments = signal<PickupGuideAttachmentResponse[]>([]);

  readonly garmentTickets = signal<GarmentTicketPendingItem[]>([]);
  readonly selectedTicketIds = signal<Set<number>>(new Set());
  readonly pullingTickets = signal(false);

  readonly draft = signal<PickupGuideDraft>({
    customer: null,
    customerSiteId: null,
    customerAreaId: null,
    vehicle: null,
    branchSalesId: null,
    pickupDate: new Date(),
    details: [],
    observation: '',
    physicalGuideNumber: '',
    garmentTicketIds: []
  });


  newLineServiceItemId: number | null = null;
  newLineQuantity = 1;
  newLineWeight: number | null = null;
  newLineObservation = '';

  get employeeDisplayName(): string {
    return this.auth.profile()?.fullName ?? 'Recolector autenticado';
  }

  get branchSalesOptions() {
    return this.auth.profile()?.branchSales ?? [];
  }

  ngOnInit(): void {
    this.vehiclesService.getAll().subscribe((vehicles) => this.vehicles.set(vehicles));

    this.loadCustomers();

    const idParam = this.route.snapshot.paramMap.get('id');
    if (idParam) {
      this.loadExisting(Number(idParam));
      return;
    }

    const branches = this.branchSalesOptions;
    if (branches.length === 1) {
      this.draft.update((d) => ({ ...d, branchSalesId: branches[0].branchSalesId }));
    }
  }

  private loadExisting(id: number): void {
    this.loadingInitial.set(true);
    this.pickupGuidesService.getById(id).subscribe({
      next: (guide) => {
        if (guide.status !== PickupGuideStatus.Draft) {
          this.notification.error('Solo se pueden editar guías en estado Borrador.');
          this.router.navigate(['/pickup-guides', id]);
          return;
        }
        this.guideId.set(guide.id);
        this.attachments.set(guide.attachments);
        this.draft.set({
          customer: { id: guide.customerId, businessName: guide.customerName },
          customerSiteId: guide.customerSiteId ?? null,
          customerAreaId: guide.customerAreaId ?? null,
          vehicle: guide.vehicleId
            ? { id: guide.vehicleId, plate: guide.vehiclePlate ?? '', description: guide.vehicleDescription ?? '' }
            : null,
          branchSalesId: guide.branchSalesId,
          pickupDate: new Date(guide.pickupDate),
          details: guide.details.map((d) => ({
            serviceItemId: d.serviceItemId,
            quantity: d.quantity,
            weight: d.weight,
            observation: d.observation,
            serviceItemName: d.serviceItemName,
            unitPrice: d.unitPrice
          })),
          observation: guide.observation ?? '',
          physicalGuideNumber: guide.physicalGuideNumber ?? '',
          garmentTicketIds: []
        });
        this.loadServiceItems(guide.customerId);
        this.loadSites(guide.customerId, guide.customerSiteId ?? null, guide.customerAreaId ?? null);
        this.loadingInitial.set(false);
      },
      error: () => {
        this.loadingInitial.set(false);
        this.notification.error('No se pudo cargar la guía para editar.');
        this.router.navigate(['/pickup-guides']);
      }
    });
  }

  private loadCustomers(): void {
    this.customersService.getAll().subscribe({
      next: (customers) =>
        this.customers.set(
          [...(customers ?? [])].sort((a, b) =>
            a.businessName.localeCompare(b.businessName, 'es', { sensitivity: 'base', numeric: true })
          )
        ),
      error: (error) => this.notification.error(getErrorMessage(error, 'No se pudo cargar la lista de clientes.'))
    });
  }

  /**
   * Selecciona todo el contenido al enfocar, para escribir encima sin borrar el número.
   * Se difiere porque en móvil el toque mueve el cursor después del focus y anularía la selección.
   */
  selectAllOnFocus(event: FocusEvent): void {
    const input = event.target as HTMLInputElement;
    setTimeout(() => input.select());
  }

  onCustomerSearch(term: string): void {
    this.customerSearchTerm.set(term);
    // Si el usuario edita el texto después de elegir, el cliente elegido ya no corresponde a
    // lo que se ve; se limpia para que tenga que volver a tocarlo en la lista.
    if (this.draft().customer && term !== this.draft().customer!.businessName) {
      this.draft.update((d) => ({ ...d, customer: null }));
    }
  }

  displayCustomer = (customer: CustomerLookup | string | null): string =>
    typeof customer === 'string' ? customer : customer?.businessName ?? '';

  selectCustomer(customer: CustomerLookup): void {
    const isSameCustomer = this.draft().customer?.id === customer.id;
    this.draft.update((d) => ({
      ...d,
      customer,
      details: isSameCustomer ? d.details : [],
      garmentTicketIds: isSameCustomer ? d.garmentTicketIds : []
    }));
    this.loadServiceItems(customer.id);

    // Las sedes solo se recargan (y la sede/área se limpian) si de verdad cambió el cliente.
    if (this.sitesCustomerId !== customer.id) {
      this.draft.update((d) => ({ ...d, customerSiteId: null, customerAreaId: null }));
      this.loadSites(customer.id, null, null);
    }

    if (!this.guideId()) {
      this.selectedTicketIds.set(new Set());
      this.loadGarmentTickets(customer.id);
    }
  }

  /**
   * Carga las sedes del cliente y aplica la selección: se respeta la sede/área indicada si sigue
   * activa; si no, con una sola opción se autoselecciona y con varias el chofer debe elegir.
   */
  private loadSites(customerId: number, siteId: number | null, areaId: number | null): void {
    const seq = ++this.sitesRequestSeq;
    this.sitesCustomerId = customerId;
    this.customerSites.set([]);
    this.loadingSites.set(true);
    this.customersService.getSites(customerId).subscribe({
      next: (sites) => {
        if (seq !== this.sitesRequestSeq) {
          return;
        }
        const list = sites ?? [];
        this.customerSites.set(list);
        this.loadingSites.set(false);
        const site = list.find((s) => s.id === siteId) ?? (list.length === 1 ? list[0] : null);
        this.applySite(site, areaId);
      },
      error: (error) => {
        if (seq !== this.sitesRequestSeq) {
          return;
        }
        this.customerSites.set([]);
        this.loadingSites.set(false);
        this.draft.update((d) => ({ ...d, customerSiteId: null, customerAreaId: null }));
        this.notification.error(getErrorMessage(error, 'No se pudieron cargar las sedes del cliente.'));
      }
    });
  }

  selectSite(siteId: number): void {
    const site = this.customerSites().find((s) => s.id === siteId) ?? null;
    this.applySite(site, null);
  }

  selectArea(areaId: number): void {
    this.draft.update((d) => ({ ...d, customerAreaId: areaId }));
  }

  /** Fija la sede y reinicia el área según las áreas de esa sede (1 → automática). */
  private applySite(site: CustomerSiteLookup | null, areaId: number | null): void {
    const areas = site?.areas ?? [];
    const area = areas.find((a) => a.id === areaId) ?? (areas.length === 1 ? areas[0] : null);
    this.draft.update((d) => ({ ...d, customerSiteId: site?.id ?? null, customerAreaId: area?.id ?? null }));
  }

  private loadGarmentTickets(customerId: number): void {
    this.garmentTicketsService.getPending(customerId).subscribe({
      next: (tickets) => {
        // Los tickets ya jalados siguen "Pending" en el backend hasta que la guia se
        // guarde de verdad, asi que si el usuario vuelve a seleccionar el mismo cliente
        // (re-disparando esta carga) hay que excluirlos o se podrian jalar dos veces.
        const alreadyPulled = new Set(this.draft().garmentTicketIds);
        this.garmentTickets.set(tickets.filter((ticket) => !alreadyPulled.has(ticket.id)));
      },
      error: () => this.garmentTickets.set([])
    });
  }

  toggleTicketSelection(ticketId: number): void {
    this.selectedTicketIds.update((current) => {
      const next = new Set(current);
      if (next.has(ticketId)) {
        next.delete(ticketId);
      } else {
        next.add(ticketId);
      }
      return next;
    });
  }

  pullSelectedTickets(): void {
    const ticketIds = Array.from(this.selectedTicketIds());
    if (ticketIds.length === 0) {
      return;
    }

    this.pullingTickets.set(true);
    this.garmentTicketsService.aggregate(ticketIds).subscribe({
      next: (aggregatedLines) => {
        this.draft.update((d) => {
          const details = [...d.details];
          for (const line of aggregatedLines) {
            const serviceItem = this.serviceItems().find((s) => s.id === line.serviceItemId);
            const existing = details.find((detail) => detail.serviceItemId === line.serviceItemId);
            if (existing) {
              existing.quantity += line.quantity;
            } else {
              details.push({
                serviceItemId: line.serviceItemId,
                quantity: line.quantity,
                weight: null,
                observation: null,
                serviceItemName: serviceItem?.name ?? `Servicio ${line.serviceItemId}`,
                unitPrice: serviceItem?.unitPrice ?? 0
              });
            }
          }
          return { ...d, details, garmentTicketIds: [...d.garmentTicketIds, ...ticketIds] };
        });

        this.garmentTickets.update((tickets) => tickets.filter((t) => !ticketIds.includes(t.id)));
        this.selectedTicketIds.set(new Set());
        this.pullingTickets.set(false);
        this.notification.success('Prendas de ropería agregadas a la guía.');
      },
      error: (error) => {
        this.pullingTickets.set(false);
        this.notification.error(getErrorMessage(error, 'No se pudieron agregar las prendas seleccionadas.'));
      }
    });
  }

  private loadServiceItems(customerId: number): void {
    this.serviceItemsService.getByCustomer(customerId).subscribe({
      next: (items) =>
        this.serviceItems.set(
          [...(items ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base', numeric: true }))
        ),
      error: (error) => {
        this.serviceItems.set([]);
        this.notification.error(getErrorMessage(error, 'No se pudieron cargar los servicios del cliente.'));
      }
    });
  }

  selectVehicle(vehicle: VehicleLookup | null): void {
    this.draft.update((d) => ({ ...d, vehicle }));
  }

  compareVehicles(a: VehicleLookup | null, b: VehicleLookup | null): boolean {
    return (a?.id ?? null) === (b?.id ?? null);
  }

  selectBranchSales(branchSalesId: number): void {
    this.draft.update((d) => ({ ...d, branchSalesId }));
  }

  addDetailLine(): void {
    const serviceItem = this.serviceItems().find((s) => s.id === this.newLineServiceItemId);
    if (!serviceItem || this.newLineQuantity <= 0) {
      return;
    }
    this.draft.update((d) => ({
      ...d,
      details: [
        ...d.details,
        {
          serviceItemId: serviceItem.id,
          serviceItemName: serviceItem.name,
          unitPrice: serviceItem.unitPrice,
          quantity: this.newLineQuantity,
          weight: this.newLineWeight,
          observation: this.newLineObservation || null
        }
      ]
    }));
    this.newLineServiceItemId = null;
    this.newLineQuantity = 1;
    this.newLineWeight = null;
    this.newLineObservation = '';
  }

  removeDetailLine(index: number): void {
    this.draft.update((d) => ({ ...d, details: d.details.filter((_, i) => i !== index) }));
  }

  updateObservation(value: string): void {
    this.draft.update((d) => ({ ...d, observation: value }));
  }

  readonly today = new Date();

  // El calendario devuelve la fecha a medianoche; se conserva la hora actual para que la
  // guía no quede registrada a las 00:00 (y no se corra de día al convertir a UTC).
  updatePickupDate(value: Date | null): void {
    if (!value) {
      return;
    }
    const now = new Date();
    const pickupDate = new Date(value);
    pickupDate.setHours(now.getHours(), now.getMinutes(), now.getSeconds(), 0);
    this.draft.update((d) => ({ ...d, pickupDate }));
  }

  updatePhysicalGuideNumber(value: string): void {
    this.draft.update((d) => ({ ...d, physicalGuideNumber: value }));
  }

  canSaveDraft(): boolean {
    const d = this.draft();
    return this.customerStepValid() && d.details.length > 0;
  }

  private buildUpdateRequest(): UpdatePickupGuideRequest {
    const d = this.draft();
    return {
      customerId: d.customer!.id,
      customerSiteId: d.customerSiteId,
      customerAreaId: d.customerAreaId,
      branchSalesId: d.branchSalesId!,
      pickupDate: d.pickupDate.toISOString(),
      observation: d.observation || null,
      vehicleId: d.vehicle?.id ?? null,
      details: d.details.map(({ serviceItemId, quantity, weight, observation }) => ({ serviceItemId, quantity, weight, observation }))
    };
  }

  private buildCreateRequest(): CreatePickupGuideRequest {
    const d = this.draft();
    return {
      ...this.buildUpdateRequest(),
      physicalGuideNumber: d.physicalGuideNumber || null,
      garmentIntakeTicketIds: d.garmentTicketIds.length ? d.garmentTicketIds : null
    };
  }

  ensureGuideSaved(onSuccess: () => void): void {
    if (!this.canSaveDraft()) {
      this.notification.error('Complete cliente y al menos un servicio antes de continuar.');
      return;
    }
    this.saving.set(true);
    const currentId = this.guideId();
    const call = currentId
      ? this.pickupGuidesService.update(currentId, this.buildUpdateRequest())
      : this.pickupGuidesService.create(this.buildCreateRequest());

    call.subscribe({
      next: (guide) => {
        this.guideId.set(guide.id);
        this.attachments.set(guide.attachments);
        this.saving.set(false);
        onSuccess();
      },
      error: (error) => {
        this.saving.set(false);
        this.notification.error(getErrorMessage(error, 'No se pudo guardar la guía de recojo.'));
      }
    });
  }

  saveAndContinue(stepper: MatStepper): void {
    this.ensureGuideSaved(() => stepper.next());
  }

  finish(): void {
    this.notification.success('Guía registrada correctamente.');
    this.router.navigate(['/pickup-guides', this.guideId()]);
  }

  onSignatureSaved(file: File): void {
    const id = this.guideId();
    if (!id) {
      this.notification.error('Primero guarde la guía para poder registrar la firma.');
      return;
    }
    if (this.savingSignature()) {
      return;
    }
    this.savingSignature.set(true);
    this.attachmentsService.upload(id, file, PickupGuideAttachmentType.Signature).subscribe({
      next: (httpEvent) => {
        // upload() reporta progreso; solo la respuesta final indica que terminó.
        if (httpEvent.type === HttpEventType.Response) {
          this.savingSignature.set(false);
          this.signatureUploaded.set(true);
          this.notification.success('Firma guardada correctamente.');
        }
      },
      error: (error) => {
        this.savingSignature.set(false);
        this.notification.error(getErrorMessage(error, 'No se pudo guardar la firma.'));
      }
    });
  }

  cancel(): void {
    this.router.navigate(['/pickup-guides']);
  }
}

/** Minúsculas y sin tildes, para que "limpieza" encuentre "LIMPIEZA" y "Peru" encuentre "Perú". */
function normalizeText(value: string | null | undefined): string {
  return (value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}
