import { useMemo, useState } from 'react';
import { BriefcaseBusiness, FileText, MessageCircle } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { Card } from '@components/ui/Card';
import { Checkbox } from '@components/ui/Checkbox';
import { Input } from '@components/ui/Input';
import { Select, SelectOption } from '@components/ui/Select';
import { useBusinessInfo } from '@services/businessInfo';
import { whatsappLink } from '@lib/whatsapp';

const REQUEST_TYPES = [
  { value: 'EVENTO', label: 'Evento corporativo' },
  { value: 'REGALOS', label: 'Regalos corporativos' },
  { value: 'CELEBRACION', label: 'Celebración interna' },
  { value: 'VOLUMEN', label: 'Pedido por volumen' },
] as const;

const encodeMail = (value: string) => encodeURIComponent(value);

export const BusinessQuotePanel = ({ selectedLocation }: { selectedLocation?: string }) => {
  const business = useBusinessInfo();
  const [requestType, setRequestType] = useState<(typeof REQUEST_TYPES)[number]['value']>('EVENTO');
  const [company, setCompany] = useState('');
  const [ruc, setRuc] = useState('');
  const [contact, setContact] = useState('');
  const [email, setEmail] = useState('');
  const [quantity, setQuantity] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [needsInvoice, setNeedsInvoice] = useState(false);

  const requestLabel = REQUEST_TYPES.find((item) => item.value === requestType)?.label ?? 'Evento corporativo';
  const message = useMemo(() => [
    'Hola, Misky Challay. Quiero solicitar una propuesta empresarial.',
    `Tipo de pedido: ${requestLabel}.`,
    `Empresa: ${company.trim() || 'Pendiente de indicar'}.`,
    `RUC: ${ruc.trim() || 'Pendiente de indicar'}.`,
    `Contacto: ${contact.trim() || 'Pendiente de indicar'}.`,
    `Correo: ${email.trim() || 'Pendiente de indicar'}.`,
    `Cantidad aproximada: ${quantity.trim() || 'Pendiente de indicar'}.`,
    `Fecha del evento: ${eventDate || 'Por confirmar'}.`,
    `Dirección o zona de entrega: ${deliveryAddress.trim() || selectedLocation || 'Por confirmar'}.`,
    `Requiere factura: ${needsInvoice ? 'Sí' : 'Por confirmar'}.`,
  ].join('\n'), [company, contact, deliveryAddress, email, eventDate, needsInvoice, quantity, requestLabel, ruc, selectedLocation]);
  const whatsapp = whatsappLink(business.whatsappPhone ?? business.phone, message);
  const emailHref = `mailto:${business.supportEmail}?subject=${encodeMail(`Propuesta empresarial · ${requestLabel}`)}&body=${encodeMail(message)}`;

  return (
    <section id="solicitar-propuesta" className="scroll-mt-24" aria-labelledby="business-quote-title">
      <Card className="overflow-hidden border-line bg-white p-0 shadow-e2">
        <div className="border-b border-line bg-gradient-to-r from-brand-50 via-white to-white px-5 py-5 sm:px-7 sm:py-6">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-700 text-white sm:size-11">
              <BriefcaseBusiness className="size-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-label font-bold uppercase tracking-[0.14em] text-brand-700">Cotización empresarial</p>
              <h1 id="business-quote-title" className="mt-1 text-2xl font-black tracking-tight text-ink sm:text-3xl">
                Cuéntanos qué necesita tu empresa
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-ink-muted">
                Completa los datos esenciales y coordinaremos cantidad, fecha, entrega y precio antes de cualquier pago.
              </p>
            </div>
          </div>
        </div>

        <div className="p-4 sm:p-6 lg:p-7">
          <div className="grid gap-3 sm:grid-cols-2">
              <Select label="Necesidad" value={requestType} onChange={(event) => setRequestType(event.target.value as typeof requestType)}>
                {REQUEST_TYPES.map((item) => <SelectOption key={item.value} value={item.value}>{item.label}</SelectOption>)}
              </Select>
              <Input label="Cantidad aproximada" type="number" min={1} placeholder="Ej. 30" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
              <Input label="Empresa" placeholder="Nombre de la empresa" value={company} onChange={(event) => setCompany(event.target.value)} />
              <Input label="RUC" inputMode="numeric" maxLength={11} placeholder="20600000000" value={ruc} onChange={(event) => setRuc(event.target.value.replace(/\D/g, '').slice(0, 11))} />
              <Input label="Persona de contacto" placeholder="Nombre y apellido" value={contact} onChange={(event) => setContact(event.target.value)} />
              <Input label="Correo de contacto" type="email" placeholder="nombre@empresa.com" value={email} onChange={(event) => setEmail(event.target.value)} />
              <Input label="Fecha del evento" type="date" value={eventDate} onChange={(event) => setEventDate(event.target.value)} />
              <Input className="sm:col-span-2" label="Dirección o zona de entrega" placeholder={selectedLocation ?? 'Distrito, local o dirección del evento'} value={deliveryAddress} onChange={(event) => setDeliveryAddress(event.target.value)} />
          </div>
          <Checkbox
            className="mt-4"
            checked={needsInvoice}
            onChange={(event) => setNeedsInvoice(event.target.checked)}
            label="Necesito factura para este pedido"
          />
          <div className="mt-5 grid gap-2 sm:grid-cols-2">
            <Button component="a" href={whatsapp ?? undefined} target="_blank" rel="noopener noreferrer" className="w-full" disabled={!whatsapp} leftIcon={<MessageCircle className="size-4" />}>
              Solicitar por WhatsApp
            </Button>
            <Button component="a" href={emailHref} className="w-full" variant="outline" leftIcon={<FileText className="size-4" />}>
              Enviar por correo
            </Button>
          </div>
          <p className="mt-3 text-label leading-5 text-ink-muted">
            La solicitud es gratuita y no confirma una compra. Validaremos disponibilidad y condiciones antes de enviarte el precio.
          </p>
        </div>
      </Card>
    </section>
  );
};
