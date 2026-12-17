export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.15";
  };
  public: {
    Tables: {
      categories: {
        Row: {
          created_at: string;
          created_by: string | null;
          description: string | null;
          id: string;
          is_active: boolean;
          name: string;
          slug: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          id?: string;
          is_active?: boolean;
          name: string;
          slug: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          id?: string;
          is_active?: boolean;
          name?: string;
          slug?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      inventory_movements: {
        Row: {
          created_at: string;
          from_status: Database["public"]["Enums"]["unit_status"] | null;
          id: string;
          movement_type: Database["public"]["Enums"]["inventory_movement_type"];
          notes: string | null;
          performed_by: string | null;
          quantity: number;
          reason: string;
          to_status: Database["public"]["Enums"]["unit_status"] | null;
          unit_id: string | null;
          variant_id: string;
        };
        Insert: {
          created_at?: string;
          from_status?: Database["public"]["Enums"]["unit_status"] | null;
          id?: string;
          movement_type: Database["public"]["Enums"]["inventory_movement_type"];
          notes?: string | null;
          performed_by?: string | null;
          quantity: number;
          reason: string;
          to_status?: Database["public"]["Enums"]["unit_status"] | null;
          unit_id?: string | null;
          variant_id: string;
        };
        Update: {
          created_at?: string;
          from_status?: Database["public"]["Enums"]["unit_status"] | null;
          id?: string;
          movement_type?: Database["public"]["Enums"]["inventory_movement_type"];
          notes?: string | null;
          performed_by?: string | null;
          quantity?: number;
          reason?: string;
          to_status?: Database["public"]["Enums"]["unit_status"] | null;
          unit_id?: string | null;
          variant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_movements_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "product_units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_movements_variant_id_fkey";
            columns: ["variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["id"];
          },
        ];
      };
      product_units: {
        Row: {
          acquired_at: string;
          condition_notes: string | null;
          created_at: string;
          created_by: string | null;
          id: string;
          imei: string | null;
          serial_number: string | null;
          status: Database["public"]["Enums"]["unit_status"];
          unit_code: string;
          updated_at: string;
          variant_id: string;
        };
        Insert: {
          acquired_at?: string;
          condition_notes?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          imei?: string | null;
          serial_number?: string | null;
          status?: Database["public"]["Enums"]["unit_status"];
          unit_code: string;
          updated_at?: string;
          variant_id: string;
        };
        Update: {
          acquired_at?: string;
          condition_notes?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          imei?: string | null;
          serial_number?: string | null;
          status?: Database["public"]["Enums"]["unit_status"];
          unit_code?: string;
          updated_at?: string;
          variant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "product_units_variant_id_fkey";
            columns: ["variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["id"];
          },
        ];
      };
      product_variants: {
        Row: {
          attributes: Json;
          cost_price_mzn: number;
          created_at: string;
          id: string;
          is_active: boolean;
          liquidation_price_mzn: number;
          min_stock_alert: number;
          name: string;
          product_id: string;
          sku: string;
          stock_available: number;
          stock_damaged: number;
          stock_lost: number;
          stock_pending_inspection: number;
          stock_sold: number;
          stock_with_reseller: number;
          suggested_sale_price_mzn: number | null;
          updated_at: string;
        };
        Insert: {
          attributes?: Json;
          cost_price_mzn?: number;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          liquidation_price_mzn?: number;
          min_stock_alert?: number;
          name: string;
          product_id: string;
          sku: string;
          stock_available?: number;
          stock_damaged?: number;
          stock_lost?: number;
          stock_pending_inspection?: number;
          stock_sold?: number;
          stock_with_reseller?: number;
          suggested_sale_price_mzn?: number | null;
          updated_at?: string;
        };
        Update: {
          attributes?: Json;
          cost_price_mzn?: number;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          liquidation_price_mzn?: number;
          min_stock_alert?: number;
          name?: string;
          product_id?: string;
          sku?: string;
          stock_available?: number;
          stock_damaged?: number;
          stock_lost?: number;
          stock_pending_inspection?: number;
          stock_sold?: number;
          stock_with_reseller?: number;
          suggested_sale_price_mzn?: number | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "product_variants_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      products: {
        Row: {
          brand: string | null;
          category_id: string | null;
          created_at: string;
          created_by: string | null;
          description: string | null;
          id: string;
          is_active: boolean;
          model: string | null;
          name: string;
          tracking_type: Database["public"]["Enums"]["product_tracking_type"];
          updated_at: string;
        };
        Insert: {
          brand?: string | null;
          category_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          id?: string;
          is_active?: boolean;
          model?: string | null;
          name: string;
          tracking_type?: Database["public"]["Enums"]["product_tracking_type"];
          updated_at?: string;
        };
        Update: {
          brand?: string | null;
          category_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          id?: string;
          is_active?: boolean;
          model?: string | null;
          name?: string;
          tracking_type?: Database["public"]["Enums"]["product_tracking_type"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "products_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          avatar_url: string | null;
          created_at: string;
          email: string;
          full_name: string;
          id: string;
          is_active: boolean;
          phone: string | null;
          updated_at: string;
        };
        Insert: {
          avatar_url?: string | null;
          created_at?: string;
          email?: string;
          full_name?: string;
          id: string;
          is_active?: boolean;
          phone?: string | null;
          updated_at?: string;
        };
        Update: {
          avatar_url?: string | null;
          created_at?: string;
          email?: string;
          full_name?: string;
          id?: string;
          is_active?: boolean;
          phone?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      user_roles: {
        Row: {
          created_at: string;
          id: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          role?: Database["public"]["Enums"]["app_role"];
          user_id?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      [_ in never]: never;
    };
    Enums: {
      app_role: "admin" | "operator";
      inventory_movement_type:
        | "stock_in"
        | "adjustment_in"
        | "adjustment_out"
        | "status_change"
        | "consignment_out"
        | "return_in"
        | "sale_out";
      product_tracking_type: "unit" | "quantity";
      unit_status:
        | "available"
        | "with_reseller"
        | "sold"
        | "pending_inspection"
        | "damaged"
        | "lost";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "operator"],
      inventory_movement_type: [
        "stock_in",
        "adjustment_in",
        "adjustment_out",
        "status_change",
        "consignment_out",
        "return_in",
        "sale_out",
      ],
      product_tracking_type: ["unit", "quantity"],
      unit_status: [
        "available",
        "with_reseller",
        "sold",
        "pending_inspection",
        "damaged",
        "lost",
      ],
    },
  },
} as const;
