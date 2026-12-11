import type { Entities, EntityName } from "../../domain/entities.js";

export interface Store {
  find<K extends EntityName>(
    name: K,
    filter?: Partial<Entities[K]>,
  ): Promise<Entities[K][]>;
  get<K extends EntityName>(
    name: K,
    id: string,
    lock?: boolean,
  ): Promise<Entities[K] | undefined>;
  insert<K extends EntityName>(
    name: K,
    entity: Entities[K],
  ): Promise<Entities[K]>;
  update<K extends EntityName>(
    name: K,
    id: string,
    changes: Partial<Entities[K]>,
  ): Promise<Entities[K]>;
  remove<K extends EntityName>(
    name: K,
    filter: Partial<Entities[K]>,
  ): Promise<void>;
  nextTicket(municipalityId: string, issuedOn: string): Promise<number>;
  transaction<T>(operation: (store: Store) => Promise<T>): Promise<T>;
}
