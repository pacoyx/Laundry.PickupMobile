import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { GarmentTicketPendingItem, PickupGuideDetailLineRequest } from '../models/pickup-mobile.models';

@Injectable({ providedIn: 'root' })
export class GarmentTicketsService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/pickup-mobile`;

  getPending(customerId: number, ticketNumber?: string): Observable<GarmentTicketPendingItem[]> {
    const params = ticketNumber ? new HttpParams().set('ticketNumber', ticketNumber) : undefined;
    return this.http.get<GarmentTicketPendingItem[]>(
      `${this.baseUrl}/customers/${customerId}/garment-tickets/pending`,
      { params }
    );
  }

  aggregate(ticketIds: number[]): Observable<PickupGuideDetailLineRequest[]> {
    return this.http.post<PickupGuideDetailLineRequest[]>(`${this.baseUrl}/garment-tickets/aggregate`, {
      ticketIds
    });
  }
}
