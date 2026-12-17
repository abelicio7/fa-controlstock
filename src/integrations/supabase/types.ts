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
      audit_logs: {
        Row: {
          action: string;
          actor_id: string | null;
          actor_name: string | null;
          created_at: string;
          details: Json;
          entity_id: string | null;
          entity_type: string;
          id: string;
          summary: string;
        };
        Insert: {
          action: string;
          actor_id?: string | null;
          actor_name?: string | null;
          created_at?: string;
          details?: Json;
          entity_id?: string | null;
          entity_type: string;
          id?: string;
          summary: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          actor_name?: string | null;
          created_at?: string;
          details?: Json;
          entity_id?: string | null;
          entity_type?: string;
          id?: string;
          summary?: string;
        };
        Relationships: [];
      };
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
      consignment_returns: {
        Row: {
          created_at: string;
          delivery_id: string;
          delivery_item_id: string;
          id: string;
          inspected_at: string | null;
          inspected_by: string | null;
          inspection_notes: string | null;
          inspection_status: Database["public"]["Enums"]["return_inspection_status"];
          photo_path: string | null;
          photo_paths: string[];
          quantity: number;
          reason: string;
          recorded_by: string | null;
          reseller_id: string;
          return_code: string;
          returned_at: string;
          unit_id: string | null;
          updated_at: string;
          variant_id: string;
        };
        Insert: {
          created_at?: string;
          delivery_id: string;
          delivery_item_id: string;
          id?: string;
          inspected_at?: string | null;
          inspected_by?: string | null;
          inspection_notes?: string | null;
          inspection_status?: Database["public"]["Enums"]["return_inspection_status"];
          photo_path?: string | null;
          photo_paths?: string[];
          quantity: number;
          reason: string;
          recorded_by?: string | null;
          reseller_id: string;
          return_code?: string;
          returned_at?: string;
          unit_id?: string | null;
          updated_at?: string;
          variant_id: string;
        };
        Update: {
          created_at?: string;
          delivery_id?: string;
          delivery_item_id?: string;
          id?: string;
          inspected_at?: string | null;
          inspected_by?: string | null;
          inspection_notes?: string | null;
          inspection_status?: Database["public"]["Enums"]["return_inspection_status"];
          photo_path?: string | null;
          photo_paths?: string[];
          quantity?: number;
          reason?: string;
          recorded_by?: string | null;
          reseller_id?: string;
          return_code?: string;
          returned_at?: string;
          unit_id?: string | null;
          updated_at?: string;
          variant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "consignment_returns_delivery_id_fkey";
            columns: ["delivery_id"];
            isOneToOne: false;
            referencedRelation: "deliveries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "consignment_returns_delivery_item_id_fkey";
            columns: ["delivery_item_id"];
            isOneToOne: false;
            referencedRelation: "delivery_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "consignment_returns_reseller_id_fkey";
            columns: ["reseller_id"];
            isOneToOne: false;
            referencedRelation: "resellers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "consignment_returns_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "product_units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "consignment_returns_variant_id_fkey";
            columns: ["variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["id"];
          },
        ];
      };
      deliveries: {
        Row: {
          created_at: string;
          delivered_at: string;
          delivered_by: string | null;
          delivery_code: string;
          expected_return_at: string | null;
          id: string;
          notes: string | null;
          photo_path: string | null;
          photo_paths: string[];
          reseller_id: string;
          status: Database["public"]["Enums"]["delivery_status"];
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          delivered_at?: string;
          delivered_by?: string | null;
          delivery_code?: string;
          expected_return_at?: string | null;
          id?: string;
          notes?: string | null;
          photo_path?: string | null;
          photo_paths?: string[];
          reseller_id: string;
          status?: Database["public"]["Enums"]["delivery_status"];
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          delivered_at?: string;
          delivered_by?: string | null;
          delivery_code?: string;
          expected_return_at?: string | null;
          id?: string;
          notes?: string | null;
          photo_path?: string | null;
          photo_paths?: string[];
          reseller_id?: string;
          status?: Database["public"]["Enums"]["delivery_status"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "deliveries_reseller_id_fkey";
            columns: ["reseller_id"];
            isOneToOne: false;
            referencedRelation: "resellers";
            referencedColumns: ["id"];
          },
        ];
      };
      delivery_attachments: {
        Row: {
          created_at: string;
          delivery_id: string;
          file_name: string;
          file_size_bytes: number | null;
          id: string;
          mime_type: string | null;
          storage_path: string;
          uploaded_by: string | null;
        };
        Insert: {
          created_at?: string;
          delivery_id: string;
          file_name: string;
          file_size_bytes?: number | null;
          id?: string;
          mime_type?: string | null;
          storage_path: string;
          uploaded_by?: string | null;
        };
        Update: {
          created_at?: string;
          delivery_id?: string;
          file_name?: string;
          file_size_bytes?: number | null;
          id?: string;
          mime_type?: string | null;
          storage_path?: string;
          uploaded_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "delivery_attachments_delivery_id_fkey";
            columns: ["delivery_id"];
            isOneToOne: false;
            referencedRelation: "deliveries";
            referencedColumns: ["id"];
          },
        ];
      };
      delivery_items: {
        Row: {
          agreed_liquidation_price_mzn: number;
          created_at: string;
          delivery_id: string;
          id: string;
          notes: string | null;
          quantity: number;
          quantity_returned: number;
          quantity_sold: number;
          status: Database["public"]["Enums"]["delivery_item_status"];
          unit_id: string | null;
          updated_at: string;
          variant_id: string;
        };
        Insert: {
          agreed_liquidation_price_mzn: number;
          created_at?: string;
          delivery_id: string;
          id?: string;
          notes?: string | null;
          quantity?: number;
          quantity_returned?: number;
          quantity_sold?: number;
          status?: Database["public"]["Enums"]["delivery_item_status"];
          unit_id?: string | null;
          updated_at?: string;
          variant_id: string;
        };
        Update: {
          agreed_liquidation_price_mzn?: number;
          created_at?: string;
          delivery_id?: string;
          id?: string;
          notes?: string | null;
          quantity?: number;
          quantity_returned?: number;
          quantity_sold?: number;
          status?: Database["public"]["Enums"]["delivery_item_status"];
          unit_id?: string | null;
          updated_at?: string;
          variant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "delivery_items_delivery_id_fkey";
            columns: ["delivery_id"];
            isOneToOne: false;
            referencedRelation: "deliveries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "delivery_items_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "product_units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "delivery_items_variant_id_fkey";
            columns: ["variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_movements: {
        Row: {
          created_at: string;
          delivery_id: string | null;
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
          delivery_id?: string | null;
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
          delivery_id?: string | null;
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
            foreignKeyName: "inventory_movements_delivery_id_fkey";
            columns: ["delivery_id"];
            isOneToOne: false;
            referencedRelation: "deliveries";
            referencedColumns: ["id"];
          },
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
      notification_reads: {
        Row: {
          alert_key: string;
          id: string;
          read_at: string;
          user_id: string;
        };
        Insert: {
          alert_key: string;
          id?: string;
          read_at?: string;
          user_id: string;
        };
        Update: {
          alert_key?: string;
          id?: string;
          read_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      product_units: {
        Row: {
          acquired_at: string;
          condition_notes: string | null;
          created_at: string;
          created_by: string | null;
          current_reseller_id: string | null;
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
          current_reseller_id?: string | null;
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
          current_reseller_id?: string | null;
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
            foreignKeyName: "product_units_current_reseller_id_fkey";
            columns: ["current_reseller_id"];
            isOneToOne: false;
            referencedRelation: "resellers";
            referencedColumns: ["id"];
          },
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
          min_stock_alert: number;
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
          min_stock_alert?: number;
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
          min_stock_alert?: number;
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
      payments: {
        Row: {
          amount_mzn: number;
          created_at: string;
          id: string;
          method: Database["public"]["Enums"]["payment_method"];
          notes: string | null;
          paid_at: string;
          payment_code: string;
          proof_photo_paths: string[];
          received_by: string | null;
          reference: string | null;
          reseller_id: string | null;
          sale_id: string | null;
        };
        Insert: {
          amount_mzn: number;
          created_at?: string;
          id?: string;
          method?: Database["public"]["Enums"]["payment_method"];
          notes?: string | null;
          paid_at?: string;
          payment_code?: string;
          proof_photo_paths?: string[];
          received_by?: string | null;
          reference?: string | null;
          reseller_id?: string | null;
          sale_id?: string | null;
        };
        Update: {
          amount_mzn?: number;
          created_at?: string;
          id?: string;
          method?: Database["public"]["Enums"]["payment_method"];
          notes?: string | null;
          paid_at?: string;
          payment_code?: string;
          proof_photo_paths?: string[];
          received_by?: string | null;
          reference?: string | null;
          reseller_id?: string | null;
          sale_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "payments_reseller_id_fkey";
            columns: ["reseller_id"];
            isOneToOne: false;
            referencedRelation: "resellers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payments_sale_id_fkey";
            columns: ["sale_id"];
            isOneToOne: false;
            referencedRelation: "sales";
            referencedColumns: ["id"];
          },
        ];
      };
      resellers: {
        Row: {
          address: string | null;
          alt_phone: string | null;
          business_name: string | null;
          created_at: string;
          created_by: string | null;
          credit_limit_mzn: number | null;
          document_number: string | null;
          full_name: string;
          id: string;
          is_active: boolean;
          notes: string | null;
          phone: string;
          updated_at: string;
        };
        Insert: {
          address?: string | null;
          alt_phone?: string | null;
          business_name?: string | null;
          created_at?: string;
          created_by?: string | null;
          credit_limit_mzn?: number | null;
          document_number?: string | null;
          full_name: string;
          id?: string;
          is_active?: boolean;
          notes?: string | null;
          phone: string;
          updated_at?: string;
        };
        Update: {
          address?: string | null;
          alt_phone?: string | null;
          business_name?: string | null;
          created_at?: string;
          created_by?: string | null;
          credit_limit_mzn?: number | null;
          document_number?: string | null;
          full_name?: string;
          id?: string;
          is_active?: boolean;
          notes?: string | null;
          phone?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      sale_items: {
        Row: {
          created_at: string;
          delivery_item_id: string | null;
          final_unit_price_mzn: number;
          id: string;
          liquidation_unit_price_mzn: number;
          quantity: number;
          sale_id: string;
          unit_id: string | null;
          variant_id: string;
        };
        Insert: {
          created_at?: string;
          delivery_item_id?: string | null;
          final_unit_price_mzn: number;
          id?: string;
          liquidation_unit_price_mzn: number;
          quantity: number;
          sale_id: string;
          unit_id?: string | null;
          variant_id: string;
        };
        Update: {
          created_at?: string;
          delivery_item_id?: string | null;
          final_unit_price_mzn?: number;
          id?: string;
          liquidation_unit_price_mzn?: number;
          quantity?: number;
          sale_id?: string;
          unit_id?: string | null;
          variant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "sale_items_delivery_item_id_fkey";
            columns: ["delivery_item_id"];
            isOneToOne: false;
            referencedRelation: "delivery_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sale_items_sale_id_fkey";
            columns: ["sale_id"];
            isOneToOne: false;
            referencedRelation: "sales";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sale_items_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "product_units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sale_items_variant_id_fkey";
            columns: ["variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["id"];
          },
        ];
      };
      sales: {
        Row: {
          channel: Database["public"]["Enums"]["sale_channel"];
          created_at: string;
          customer_name: string | null;
          customer_phone: string | null;
          delivery_id: string | null;
          id: string;
          notes: string | null;
          photo_path: string | null;
          photo_paths: string[];
          recorded_by: string | null;
          reseller_id: string | null;
          sale_code: string;
          sold_at: string;
          total_final_price_mzn: number;
          total_liquidation_due_mzn: number;
          updated_at: string;
        };
        Insert: {
          channel: Database["public"]["Enums"]["sale_channel"];
          created_at?: string;
          customer_name?: string | null;
          customer_phone?: string | null;
          delivery_id?: string | null;
          id?: string;
          notes?: string | null;
          photo_path?: string | null;
          photo_paths?: string[];
          recorded_by?: string | null;
          reseller_id?: string | null;
          sale_code?: string;
          sold_at?: string;
          total_final_price_mzn?: number;
          total_liquidation_due_mzn?: number;
          updated_at?: string;
        };
        Update: {
          channel?: Database["public"]["Enums"]["sale_channel"];
          created_at?: string;
          customer_name?: string | null;
          customer_phone?: string | null;
          delivery_id?: string | null;
          id?: string;
          notes?: string | null;
          photo_path?: string | null;
          photo_paths?: string[];
          recorded_by?: string | null;
          reseller_id?: string | null;
          sale_code?: string;
          sold_at?: string;
          total_final_price_mzn?: number;
          total_liquidation_due_mzn?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "sales_delivery_id_fkey";
            columns: ["delivery_id"];
            isOneToOne: false;
            referencedRelation: "deliveries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sales_reseller_id_fkey";
            columns: ["reseller_id"];
            isOneToOne: false;
            referencedRelation: "resellers";
            referencedColumns: ["id"];
          },
        ];
      };
      store_settings: {
        Row: {
          created_at: string;
          currency_code: string;
          daily_report_email: string | null;
          daily_report_enabled: boolean;
          daily_report_include_telegram: boolean;
          default_consignment_days: number;
          id: string;
          low_stock_notifications_enabled: boolean;
          overdue_delivery_notifications_enabled: boolean;
          reseller_debt_alert_threshold_mzn: number;
          store_name: string;
          telegram_chat_id: string | null;
          telegram_notifications_enabled: boolean;
          updated_at: string;
          updated_by: string | null;
          whatsapp_notifications_enabled: boolean;
          whatsapp_notify_phone: string | null;
        };
        Insert: {
          created_at?: string;
          currency_code?: string;
          daily_report_email?: string | null;
          daily_report_enabled?: boolean;
          daily_report_include_telegram?: boolean;
          default_consignment_days?: number;
          id?: string;
          low_stock_notifications_enabled?: boolean;
          overdue_delivery_notifications_enabled?: boolean;
          reseller_debt_alert_threshold_mzn?: number;
          store_name?: string;
          telegram_chat_id?: string | null;
          telegram_notifications_enabled?: boolean;
          updated_at?: string;
          updated_by?: string | null;
          whatsapp_notifications_enabled?: boolean;
          whatsapp_notify_phone?: string | null;
        };
        Update: {
          created_at?: string;
          currency_code?: string;
          daily_report_email?: string | null;
          daily_report_enabled?: boolean;
          daily_report_include_telegram?: boolean;
          default_consignment_days?: number;
          id?: string;
          low_stock_notifications_enabled?: boolean;
          overdue_delivery_notifications_enabled?: boolean;
          reseller_debt_alert_threshold_mzn?: number;
          store_name?: string;
          telegram_chat_id?: string | null;
          telegram_notifications_enabled?: boolean;
          updated_at?: string;
          updated_by?: string | null;
          whatsapp_notifications_enabled?: boolean;
          whatsapp_notify_phone?: string | null;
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
      cancel_consignment_delivery: {
        Args: {
          p_delivery_id: string;
          p_reason?: string;
        };
        Returns: undefined;
      };
      create_consignment_delivery: {
        Args: {
          p_expected_return_at?: string | null;
          p_items: Json;
          p_notes?: string | null;
          p_photo_path?: string | null;
          p_photo_paths?: string[];
          p_reseller_id: string;
        };
        Returns: {
          delivery_code: string;
          delivery_id: string;
        }[];
      };
      inspect_consignment_return: {
        Args: {
          p_decision: Database["public"]["Enums"]["return_inspection_status"];
          p_inspection_notes?: string | null;
          p_return_id: string;
        };
        Returns: undefined;
      };
      record_consignment_return: {
        Args: {
          p_delivery_item_id: string;
          p_notes?: string | null;
          p_photo_path?: string | null;
          p_photo_paths?: string[];
          p_quantity?: number;
          p_reason?: string;
        };
        Returns: {
          return_code: string;
          return_id: string;
        }[];
      };
      record_sale: {
        Args: {
          p_channel: Database["public"]["Enums"]["sale_channel"];
          p_customer_name?: string | null;
          p_customer_phone?: string | null;
          p_initial_payment_mzn?: number;
          p_items: Json;
          p_notes?: string | null;
          p_payment_method?: Database["public"]["Enums"]["payment_method"];
          p_payment_proof_paths?: string[];
          p_payment_reference?: string | null;
          p_photo_path?: string | null;
          p_photo_paths?: string[];
          p_reseller_id?: string | null;
        };
        Returns: {
          sale_code: string;
          sale_id: string;
        }[];
      };
    };
    Enums: {
      app_role: "admin" | "operator";
      delivery_item_status: "with_reseller" | "sold" | "returned" | "damaged" | "lost";
      delivery_status: "active" | "partially_settled" | "settled" | "cancelled";
      inventory_movement_type:
        | "stock_in"
        | "adjustment_in"
        | "adjustment_out"
        | "status_change"
        | "consignment_out"
        | "return_in"
        | "sale_out";
      payment_method: "cash" | "mpesa" | "emola" | "bank_transfer" | "pos" | "other";
      product_tracking_type: "unit" | "quantity";
      return_inspection_status:
        | "pending_inspection"
        | "approved_available"
        | "marked_damaged"
        | "marked_lost";
      sale_channel: "consignment" | "direct";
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
      delivery_item_status: ["with_reseller", "sold", "returned", "damaged", "lost"],
      delivery_status: ["active", "partially_settled", "settled", "cancelled"],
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
      payment_method: ["cash", "mpesa", "emola", "bank_transfer", "pos", "other"],
      return_inspection_status: [
        "pending_inspection",
        "approved_available",
        "marked_damaged",
        "marked_lost",
      ],
      sale_channel: ["consignment", "direct"],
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
