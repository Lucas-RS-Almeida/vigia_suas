import { v4 as uuid } from "uuid";
import type { Store } from "../../application/ports/store.js";
import type { Realtime } from "../../application/ports/security.js";
import { ArgonPasswords } from "../security/adapters.js";
import { DirectoryService } from "../../application/use-cases/directory-service.js";
import { AccessPolicy } from "../../application/use-cases/access-policy.js";
import { CareService } from "../../application/use-cases/care-service.js";
import { invariant } from "../../domain/errors.js";
import { IbgeLocalities } from "../localities/ibge-localities.js";

export async function seedDemo(
  root: Store,
  password: string,
  realtime: Realtime,
) {
  return root.transaction(async (store) => {
    invariant(
      password.length >= 10,
      400,
      "DEMO_PASSWORD precisa ter ao menos 10 caracteres.",
    );
    const masters = await store.find("users", { role: "master", active: true });
    invariant(
      masters[0],
      400,
      "Cadastre o master antes de executar a demonstração.",
    );
    invariant(
      !(await store.find("users", { email: "admin@demo.local" })).length,
      409,
      "As contas de demonstração já existem.",
    );
    const actor = await new AccessPolicy(store).principal(masters[0].id);
    const directory = new DirectoryService(
      store,
      new ArgonPasswords(),
      realtime,
      new IbgeLocalities(),
    );
    const municipality = await directory.saveMunicipality(actor, {
      name: "Município Demonstração",
      state: "PE",
    });
    const admin = await directory.saveUser(actor, {
      name: "Ana Costa",
      email: "admin@demo.local",
      role: "admin",
      municipalityId: municipality.id,
      password,
    });
    const cras = await directory.saveUnit(admin, {
      name: "CRAS Vila Nova",
      address: "Rua das Acácias, 120 · Centro",
    });
    const central = await directory.saveUnit(admin, {
      name: "Central do Cadastro Único",
      address: "Av. Municipal, 300",
    });
    const orientation = await directory.saveService(admin, {
      name: "Orientação social",
      unitId: cras.id,
    });
    const registration = await directory.saveService(admin, {
      name: "Atualização cadastral",
      unitId: central.id,
    });
    const staff = await directory.saveUser(admin, {
      name: "Joana Barros",
      email: "atendente@demo.local",
      role: "attendant",
      password,
      assignments: [{ unitId: cras.id, serviceId: orientation.id }],
    });
    const destination = await directory.saveUser(admin, {
      name: "Rafael Torres",
      email: "destino@demo.local",
      role: "attendant",
      password,
      assignments: [{ unitId: central.id, serviceId: registration.id }],
    });
    const care = new CareService(store, realtime);
    const receptionist = await directory.saveUser(admin, {
      name: "Carla Lima", email: "recepcao@demo.local", role: "receptionist", password, unitId: cras.id,
    });
    const people = [
      ["Mariana Alves de Souza", "Atualização cadastral"],
      ["Luiza Ferreira", "Orientação sobre benefícios"],
      ["Pedro Almeida", "Atualização cadastral"],
      ["Helena Ribeiro", "Acompanhamento familiar"],
      ["Carlos Gomes", "Benefício eventual"],
    ];
    for (const [index, person] of people.entries()) {
      const citizenName = person[0]!;
      const demand = person[1]!;
      const item = await care.create(receptionist, {
        citizenName,
        cpf: "52998224725",
        demand,
        description:
          "Registro fictício para apresentação do fluxo de atendimento.",
        unitId: cras.id,
        serviceId: orientation.id,
        requestId: uuid(),
      });
      if (index < 3) await care.start(staff, item.id);
      if (index === 0)
        await care.finish(staff, item.id, {
          outcome: "partial",
          notes:
            "Documentos informados. A atualização de endereço depende do cadastro.",
          action: "refer",
          destinationServiceId: registration.id,
          referralReason:
            "Dar continuidade à atualização do endereço da cidadã.",
        });
      if (index === 1)
        await care.finish(staff, item.id, {
          outcome: "resolved",
          notes: "Orientação prestada e demanda resolvida.",
          action: "complete",
        });
    }
    return {
      municipalityId: municipality.id,
      adminId: admin.id,
      attendantId: staff.id,
      receptionistId: receptionist.id,
      destinationId: destination.id,
    };
  });
}
