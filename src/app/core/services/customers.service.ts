import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { CustomerLookup, CustomerSiteLookup } from '../models/pickup-mobile.models';

@Injectable({ providedIn: 'root' })
export class CustomersService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/pickup-mobile/customers`;

  /** Todos los clientes empresa activos, ordenados por nombre (son pocos: se filtran en el celular). */
  getAll(): Observable<CustomerLookup[]> {
    return this.http.get<CustomerLookup[]>(this.baseUrl);
  }

  /** Sedes activas del cliente con sus áreas activas, ya ordenadas por el backend. */
  getSites(customerId: number): Observable<CustomerSiteLookup[]> {
    return this.http.get<CustomerSiteLookup[]>(`${this.baseUrl}/${customerId}/sites`);
  }
}
