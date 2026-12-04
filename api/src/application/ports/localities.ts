import type { IbgeMunicipality, IbgeState } from "@vigia/contracts";
export interface Localities {
  states(): Promise<IbgeState[]>;
  municipalities(state: string): Promise<IbgeMunicipality[]>;
}
