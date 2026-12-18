import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  VehicleConditionCompactLabels,
  VehicleConditionPanel,
} from '../components/VehicleConditionBadges';
import {
  DRIVABLE_STATUS_LABELS,
  DRIVABLE_STATUS_SHORT_LABELS,
  ENGINE_START_LABELS,
  ITV_STATUS_LABELS,
  MECHANICAL_STATUS_LABELS,
  PICKUP_CONDITION_DISPLAY_LABELS,
  PICKUP_CONDITION_LABELS,
  PICKUP_CONDITION_SHORT_LABELS,
  getPickupConditionLabel,
  getVehicleTransportSummary,
  resolvePickupCondition,
} from './format';
import type {
  Auction,
  DrivableStatus,
  EngineStartStatus,
  ItvStatus,
  MechanicalStatus,
  PickupCondition,
} from '../types/models';

function buildAuctionFixture(overrides: Partial<Auction> = {}): Auction {
  const now = new Date('2026-06-01T12:00:00.000Z');
  return {
    id: 'auc_test_01',
    slug: '2018-seat-leon-test',
    title: '2018 SEAT León 1.4 TSI',
    make: 'SEAT',
    model: 'León',
    year: 2018,
    mileageKm: 82000,
    category: 'segunda_mano',
    fuel: 'Gasolina',
    transmission: 'Manual 6 velocidades',
    powerHp: 125,
    exteriorColor: 'Blanco Nevada',
    location: 'Madrid',
    province: 'Madrid',
    description: 'Vehículo de prueba con mantenimiento documentado y uso particular.',
    highlights: ['Historial de revisiones'],
    coverImage: 'https://example.com/cover.jpg',
    galleryImages: ['https://example.com/cover.jpg'],
    itvStatus: 'en_vigor',
    mechanicalStatus: 'funciona_correctamente',
    engineStartStatus: 'arranca',
    drivableStatus: 'se_desplaza',
    pickupCondition: 'comprador',
    conditionNotes: '',
    sellerDeclarationAccepted: true,
    sellerDeclarationAt: now,
    version: 1,
    sellerId: 'seller_1',
    sellerName: 'Vendedor Prueba',
    startingPrice: 9500,
    minIncrement: 250,
    currentBid: 9500,
    bidCount: 1,
    highestBidderId: 'bidder_1',
    highestBidderName: 'Carlos M.',
    lastBidId: 'bid_1',
    hasReserve: false,
    reserveMet: true,
    status: 'active',
    featured: false,
    promoted: false,
    startsAt: now,
    endsAt: new Date('2026-06-08T12:00:00.000Z'),
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('Visibilidad y coherencia de condiciones de desplazamiento y transporte', () => {
  it('1. Vehículo con ITV en vigor y que se desplaza: muestra "Se desplaza" y nunca "REQUIERE TRANSPORTE"', () => {
    const auction = buildAuctionFixture({
      itvStatus: 'en_vigor',
      mechanicalStatus: 'funciona_correctamente',
      engineStartStatus: 'arranca',
      drivableStatus: 'se_desplaza',
      pickupCondition: 'comprador',
    });

    const summary = getVehicleTransportSummary({
      drivableStatus: auction.drivableStatus,
      pickupCondition: auction.pickupCondition,
    });
    expect(summary.requiresTransport).toBe(false);
    expect(summary.drivableCompactLabel).toBe('Se desplaza');

    const cardHtml = renderToStaticMarkup(
      React.createElement(VehicleConditionCompactLabels, {
        itvStatus: auction.itvStatus,
        mechanicalStatus: auction.mechanicalStatus,
        drivableStatus: auction.drivableStatus,
        pickupCondition: auction.pickupCondition,
        compact: true,
      })
    );
    expect(cardHtml).toContain(ITV_STATUS_LABELS.en_vigor);
    expect(cardHtml).toContain(DRIVABLE_STATUS_SHORT_LABELS.se_desplaza);
    expect(cardHtml).toContain(PICKUP_CONDITION_SHORT_LABELS.comprador);
    expect(cardHtml).not.toContain('REQUIERE TRANSPORTE');

    const panelHtml = renderToStaticMarkup(React.createElement(VehicleConditionPanel, { auction }));
    expect(panelHtml).toContain('1. ITV');
    expect(panelHtml).toContain('2. Estado mecánico');
    expect(panelHtml).toContain('3. Arranque del motor');
    expect(panelHtml).toContain('4. Capacidad de desplazamiento');
    expect(panelHtml).toContain('5. Recogida y transporte');
    expect(panelHtml).toContain(DRIVABLE_STATUS_LABELS.se_desplaza);
    expect(panelHtml).toContain(PICKUP_CONDITION_LABELS.comprador);
    expect(panelHtml).not.toContain('REQUIERE TRANSPORTE');
  });

  it('2. Vehículo sin ITV (o ITV caducada) que se desplaza: no deduce ni muestra "REQUIERE TRANSPORTE" por la ITV', () => {
    const itvCases: ItvStatus[] = ['sin_itv', 'caducada'];

    for (const itvStatus of itvCases) {
      const auction = buildAuctionFixture({
        itvStatus,
        mechanicalStatus: 'funciona_correctamente',
        engineStartStatus: 'arranca',
        drivableStatus: 'se_desplaza',
        pickupCondition: 'acordar',
      });

      const summary = getVehicleTransportSummary({
        drivableStatus: auction.drivableStatus,
        pickupCondition: auction.pickupCondition,
      });
      expect(summary.requiresTransport).toBe(false);

      const cardHtml = renderToStaticMarkup(
        React.createElement(VehicleConditionCompactLabels, {
          itvStatus: auction.itvStatus,
          mechanicalStatus: auction.mechanicalStatus,
          drivableStatus: auction.drivableStatus,
          pickupCondition: auction.pickupCondition,
          compact: true,
        })
      );
      expect(cardHtml).toContain(ITV_STATUS_LABELS[itvStatus]);
      expect(cardHtml).toContain('Se desplaza');
      expect(cardHtml).not.toContain('REQUIERE TRANSPORTE');

      const panelHtml = renderToStaticMarkup(
        React.createElement(VehicleConditionPanel, { auction })
      );
      expect(panelHtml).toContain(ITV_STATUS_LABELS[itvStatus]);
      expect(panelHtml).toContain(DRIVABLE_STATUS_LABELS.se_desplaza);
      expect(panelHtml).not.toContain('REQUIERE TRANSPORTE');
    }
  });

  it('3. Vehículo con ITV caducada que no se desplaza: muestra claramente "REQUIERE TRANSPORTE" en tarjeta y ficha', () => {
    const auction = buildAuctionFixture({
      itvStatus: 'caducada',
      mechanicalStatus: 'funciona_con_averias',
      engineStartStatus: 'arranca',
      drivableStatus: 'no_se_desplaza',
      pickupCondition: 'comprador',
    });

    const summary = getVehicleTransportSummary({
      drivableStatus: auction.drivableStatus,
      pickupCondition: auction.pickupCondition,
    });
    expect(summary.requiresTransport).toBe(true);
    expect(summary.drivableCompactLabel).toBe('REQUIERE TRANSPORTE');

    const cardHtml = renderToStaticMarkup(
      React.createElement(VehicleConditionCompactLabels, {
        itvStatus: auction.itvStatus,
        mechanicalStatus: auction.mechanicalStatus,
        drivableStatus: auction.drivableStatus,
        pickupCondition: auction.pickupCondition,
        compact: true,
      })
    );
    expect(cardHtml).toContain(ITV_STATUS_LABELS.caducada);
    expect(cardHtml).toContain('REQUIERE TRANSPORTE');
    expect(cardHtml).toContain(PICKUP_CONDITION_SHORT_LABELS.comprador);

    const panelHtml = renderToStaticMarkup(React.createElement(VehicleConditionPanel, { auction }));
    expect(panelHtml).toContain(ITV_STATUS_LABELS.caducada);
    expect(panelHtml).toContain(DRIVABLE_STATUS_LABELS.no_se_desplaza);
    expect(panelHtml).toContain('REQUIERE TRANSPORTE');
    expect(panelHtml).toContain(PICKUP_CONDITION_LABELS.comprador);
  });

  it('4. Vehículo averiado que no arranca: coherencia sin contradicciones tanto si no se desplaza como si no está comprobado', () => {
    const cases: Array<{
      drivableStatus: DrivableStatus;
      expectTransportBadge: boolean;
      expectedPanelText: string;
    }> = [
      {
        drivableStatus: 'no_se_desplaza',
        expectTransportBadge: true,
        expectedPanelText: DRIVABLE_STATUS_LABELS.no_se_desplaza,
      },
      {
        drivableStatus: 'no_comprobado',
        expectTransportBadge: false,
        expectedPanelText: DRIVABLE_STATUS_LABELS.no_comprobado,
      },
    ];

    for (const c of cases) {
      const auction = buildAuctionFixture({
        itvStatus: 'caducada',
        mechanicalStatus: 'averiado' satisfies MechanicalStatus,
        engineStartStatus: 'no_arranca' satisfies EngineStartStatus,
        drivableStatus: c.drivableStatus,
        pickupCondition: 'comprador',
      });

      const cardHtml = renderToStaticMarkup(
        React.createElement(VehicleConditionCompactLabels, {
          itvStatus: auction.itvStatus,
          mechanicalStatus: auction.mechanicalStatus,
          drivableStatus: auction.drivableStatus,
          pickupCondition: auction.pickupCondition,
          compact: true,
        })
      );
      const panelHtml = renderToStaticMarkup(
        React.createElement(VehicleConditionPanel, { auction })
      );

      expect(cardHtml).toContain('Averiado');
      expect(panelHtml).toContain(MECHANICAL_STATUS_LABELS.averiado);
      expect(panelHtml).toContain(ENGINE_START_LABELS.no_arranca);
      expect(panelHtml).toContain(c.expectedPanelText);

      if (c.expectTransportBadge) {
        expect(cardHtml).toContain('REQUIERE TRANSPORTE');
        expect(panelHtml).toContain('REQUIERE TRANSPORTE');
      } else {
        expect(cardHtml).toContain(DRIVABLE_STATUS_SHORT_LABELS.no_comprobado);
        expect(cardHtml).not.toContain('REQUIERE TRANSPORTE');
        expect(panelHtml).not.toContain('REQUIERE TRANSPORTE');
      }
    }
  });

  it('5. Vehículo con desplazamiento no comprobado (o sin definir): nunca muestra "REQUIERE TRANSPORTE" como hecho confirmado', () => {
    const combinations: Array<{ itvStatus: ItvStatus; drivableStatus?: DrivableStatus }> = [
      { itvStatus: 'en_vigor', drivableStatus: 'no_comprobado' },
      { itvStatus: 'caducada', drivableStatus: 'no_comprobado' },
      { itvStatus: 'sin_itv', drivableStatus: 'no_comprobado' },
      { itvStatus: 'desconocido', drivableStatus: undefined },
    ];

    for (const combo of combinations) {
      const summary = getVehicleTransportSummary({
        drivableStatus: combo.drivableStatus,
        pickupCondition: 'acordar',
      });
      expect(summary.drivableStatus).toBe('no_comprobado');
      expect(summary.requiresTransport).toBe(false);

      const auction = buildAuctionFixture({
        itvStatus: combo.itvStatus,
        drivableStatus: combo.drivableStatus,
        pickupCondition: 'acordar',
      });

      const cardHtml = renderToStaticMarkup(
        React.createElement(VehicleConditionCompactLabels, {
          itvStatus: auction.itvStatus,
          mechanicalStatus: auction.mechanicalStatus,
          drivableStatus: auction.drivableStatus,
          pickupCondition: auction.pickupCondition,
          compact: true,
        })
      );
      const panelHtml = renderToStaticMarkup(
        React.createElement(VehicleConditionPanel, { auction })
      );

      expect(cardHtml).toContain('Desplazamiento no comprobado');
      expect(cardHtml).not.toContain('REQUIERE TRANSPORTE');
      expect(panelHtml).toContain(DRIVABLE_STATUS_LABELS.no_comprobado);
      expect(panelHtml).not.toContain('REQUIERE TRANSPORTE');
    }
  });

  it('6. Las tres modalidades de recogida muestran etiquetas compactas en tarjeta y textos completos en ficha', () => {
    const modes: PickupCondition[] = ['comprador', 'entrega_vendedor', 'acordar'];

    for (const mode of modes) {
      const auction = buildAuctionFixture({
        drivableStatus: 'se_desplaza',
        pickupCondition: mode,
      });

      const cardHtml = renderToStaticMarkup(
        React.createElement(VehicleConditionCompactLabels, {
          itvStatus: auction.itvStatus,
          mechanicalStatus: auction.mechanicalStatus,
          drivableStatus: auction.drivableStatus,
          pickupCondition: auction.pickupCondition,
          compact: true,
        })
      );

      const panelHtml = renderToStaticMarkup(
        React.createElement(VehicleConditionPanel, { auction })
      );

      expect(cardHtml).toContain(PICKUP_CONDITION_SHORT_LABELS[mode]);
      expect(panelHtml).toContain(PICKUP_CONDITION_LABELS[mode]);
      expect(panelHtml).toContain(PICKUP_CONDITION_SHORT_LABELS[mode]);
      // Verifica que el bloque de condiciones no oculta elementos en móvil con clases CSS "hidden"
      expect(panelHtml).not.toMatch(/class="[^"]*\bhidden\b[^"]*"/);
    }
  });

  it('7. Vehículos antiguos sin pickupCondition (undefined, null o vacío): muestran estado neutro explícito sin atribuir responsabilidad al comprador ni al vendedor', () => {
    const legacyInputs: Array<PickupCondition | string | null | undefined> = [
      undefined,
      null,
      '',
      'valor_desconocido',
    ];

    for (const rawPickup of legacyInputs) {
      expect(resolvePickupCondition(rawPickup)).toBe('no_especificado');
      expect(getPickupConditionLabel(rawPickup)).toBe(
        'Condiciones de transporte no especificadas'
      );

      const summary = getVehicleTransportSummary({
        drivableStatus: 'se_desplaza',
        pickupCondition: rawPickup,
      });
      expect(summary.pickupCondition).toBe('no_especificado');
      expect(summary.pickupSpecified).toBe(false);
      expect(summary.pickupCompactLabel).toBe('Transporte no especificado');
      expect(summary.pickupFullLabel).toBe(
        PICKUP_CONDITION_DISPLAY_LABELS.no_especificado
      );

      const legacyAuction = buildAuctionFixture({
        drivableStatus: 'se_desplaza',
        pickupCondition: undefined,
      });

      const cardHtml = renderToStaticMarkup(
        React.createElement(VehicleConditionCompactLabels, {
          itvStatus: legacyAuction.itvStatus,
          mechanicalStatus: legacyAuction.mechanicalStatus,
          drivableStatus: legacyAuction.drivableStatus,
          pickupCondition: legacyAuction.pickupCondition,
          compact: true,
        })
      );

      const panelHtml = renderToStaticMarkup(
        React.createElement(VehicleConditionPanel, { auction: legacyAuction })
      );

      // Etiqueta neutra visible y coherente entre tarjeta y ficha
      expect(cardHtml).toContain('Transporte no especificado');
      expect(panelHtml).toContain('Condiciones de transporte no especificadas');
      expect(panelHtml).toContain('Transporte no especificado');

      // Nunca atribuye automáticamente comprador, vendedor ni acuerdo
      expect(cardHtml).not.toContain(PICKUP_CONDITION_SHORT_LABELS.comprador);
      expect(cardHtml).not.toContain(PICKUP_CONDITION_SHORT_LABELS.entrega_vendedor);
      expect(cardHtml).not.toContain(PICKUP_CONDITION_SHORT_LABELS.acordar);
      expect(panelHtml).not.toContain(PICKUP_CONDITION_LABELS.comprador);
      expect(panelHtml).not.toContain(PICKUP_CONDITION_LABELS.entrega_vendedor);
      expect(panelHtml).not.toContain(PICKUP_CONDITION_LABELS.acordar);
    }
  });
});
