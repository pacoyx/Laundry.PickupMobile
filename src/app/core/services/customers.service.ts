import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { CustomerLookup } from '../models/pickup-mobile.models';

@Injectable({ providedIn: 'root' })
export class CustomersService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/pickup-mobile/customers`;

  /** Todos los clientes empresa activos, ordenados por nombre (son pocos: se filtran en el celular). */
  getAll(): Observable<CustomerLookup[]> {
    return this.http.get<CustomerLookup[]>(this.baseUrl);
  }
}
