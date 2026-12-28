export function bronzeFields(input) {
  const name = typeof input?.name === 'string' ? input.name.trim() : '';
  const phone = typeof input?.phone === 'string' ? input.phone.trim()
    .replace(/[٠-٩۰-۹]/g, c => String(c.charCodeAt(0) % 16)).replace(/[ ()-]/g,'') : '';
  const errors = {};
  if (!name) errors.name = 'nameRequired';
  else if (name.length < 2 || name.length > 100) errors.name = 'nameLength';
  if (!phone) errors.phone = 'phoneRequired';
  else if (!/^\+?\d+$/.test(phone)) errors.phone = 'digits';
  else if (/^(01|\+201|00201)/.test(phone) && !/^(0|\+20|0020)1[0125]\d{8}$/.test(phone)) errors.phone = 'egypt';
  else if (!/^\+?\d{8,15}$/.test(phone)) errors.phone = 'length';
  return { name, phone, errors };
}
