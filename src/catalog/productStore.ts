export interface CompatibleOffer {
  id: string;
  name: string;
  description: string;
  monthlyPrice: number;
  compatibilityTags: string[];
}

export interface RecommendedAccessory {
  id: string;
  name: string;
  price: number;
  imageUrl: string;
}

export interface OnboardingRequirements {
  esimSupported: boolean;
  fiveGCompatible: boolean;
  ricaRequired: boolean;
}

export interface ProductDetail {
  productId: string;
  productType: string;
  marketAvailability: string[];
  price: {
    onceOff: number;
    currency: string;
  };
  compatibleOffers: CompatibleOffer[];
  recommendedAccessories: RecommendedAccessory[];
  onboardingRequirements: OnboardingRequirements;
}

const products: Record<string, ProductDetail> = {
  "iphone-15-pro": {
    productId: "iphone-15-pro",
    productType: "DEVICE",
    marketAvailability: ["ZA", "TZ", "MZ"],
    price: {
      onceOff: 24999,
      currency: "ZAR",
    },
    compatibleOffers: [
      {
        id: "plan-red-premium-5g",
        name: "Red Premium 5G",
        description: "Unlimited calls, SMS and 50GB data on 5G",
        monthlyPrice: 1299,
        compatibilityTags: ["5G", "UNLIMITED_CALLS", "50GB"],
      },
      {
        id: "plan-unlimited-20gb",
        name: "Unlimited 20GB",
        description: "Unlimited calls and SMS with 20GB data",
        monthlyPrice: 799,
        compatibilityTags: ["4G", "5G", "UNLIMITED_CALLS", "20GB"],
      },
      {
        id: "plan-smart-xl",
        name: "Smart XL",
        description: "10GB data with discounted handset pricing",
        monthlyPrice: 549,
        compatibilityTags: ["4G", "10GB"],
      },
    ],
    recommendedAccessories: [
      {
        id: "acc-magsafe-charger",
        name: "MagSafe Charger 15W",
        price: 799,
        imageUrl: "/images/accessories/magsafe-charger.png",
      },
      {
        id: "acc-clear-case-iphone15",
        name: "Clear Protective Case",
        price: 349,
        imageUrl: "/images/accessories/clear-case-iphone15.png",
      },
      {
        id: "acc-airpods-pro-2",
        name: "AirPods Pro (2nd Gen)",
        price: 5999,
        imageUrl: "/images/accessories/airpods-pro-2.png",
      },
      {
        id: "acc-apple-watch-se",
        name: "Apple Watch SE",
        price: 6499,
        imageUrl: "/images/accessories/apple-watch-se.png",
      },
    ],
    onboardingRequirements: {
      esimSupported: true,
      fiveGCompatible: true,
      ricaRequired: true,
    },
  },
};

export function findProduct(productId: string): ProductDetail | undefined {
  return products[productId];
}
