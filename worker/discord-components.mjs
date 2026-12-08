export const componentsV2 = 1 << 15;

export function frame(...components) {
  return {type:17,components};
}

export function textDisplay(content) {
  return {type:10,content};
}

export function bannerGallery(url, description) {
  return {type:12,items:[{media:{url},description}]};
}

export function clearLegacyLayout(payload) {
  return {...payload,content:null,embeds:[]};
}
