export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: '17.1'
  }
  public: {
    Tables: {
      clinics: {
        Row: {
          address: string | null
          code: string
          created_at: string
          id: number
          is_active: boolean
          logo_url: string | null
          name: string
          phone: string | null
          updated_at: string
        }
        Insert: {
          address?: string | null
          code: string
          created_at?: string
          id?: never
          is_active?: boolean
          logo_url?: string | null
          name: string
          phone?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          code?: string
          created_at?: string
          id?: never
          is_active?: boolean
          logo_url?: string | null
          name?: string
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      clinic_rooms: {
        Row: {
          clinic_id: number
          created_at: string
          description: string | null
          id: number
          is_active: boolean
          name: string
          room_code: string
          sort_order: number
          updated_at: string
          user_id: string
        }
        Insert: {
          clinic_id?: number
          created_at?: string
          description?: string | null
          id?: never
          is_active?: boolean
          name: string
          room_code: string
          sort_order?: number
          updated_at?: string
          user_id?: string
        }
        Update: {
          clinic_id?: number
          created_at?: string
          description?: string | null
          id?: never
          is_active?: boolean
          name?: string
          room_code?: string
          sort_order?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'clinic_rooms_clinic_id_fkey'
            columns: ['clinic_id']
            isOneToOne: false
            referencedRelation: 'clinics'
            referencedColumns: ['id']
          },
        ]
      }
      appointments: {
        Row: {
          appointment_at: string
          clinic_id: number
          created_at: string
          id: number
          notes: string | null
          patient_id: number
          reason: string | null
          status: string
          updated_at: string
          user_id: string
          visit_type: string
        }
        Insert: {
          appointment_at: string
          clinic_id?: number
          created_at?: string
          id?: never
          notes?: string | null
          patient_id: number
          reason?: string | null
          status?: string
          updated_at?: string
          user_id?: string
          visit_type: string
        }
        Update: {
          appointment_at?: string
          clinic_id?: number
          created_at?: string
          id?: never
          notes?: string | null
          patient_id?: number
          reason?: string | null
          status?: string
          updated_at?: string
          user_id?: string
          visit_type?: string
        }
        Relationships: [
          {
            foreignKeyName: 'appointments_patient_id_fkey'
            columns: ['patient_id']
            isOneToOne: false
            referencedRelation: 'patients'
            referencedColumns: ['id']
          },
        ]
      }
      herbs: {
        Row: {
          category: string
          clinic_id: number
          created_at: string
          dosage_form: string | null
          id: number
          inventory_type: string
          manufacturer: string | null
          min_stock: number
          name: string
          notes: string | null
          stock_quantity: number
          taste_nature: string | null
          unit: string
          unit_price: number
          updated_at: string
          user_id: string
        }
        Insert: {
          category: string
          clinic_id?: number
          created_at?: string
          dosage_form?: string | null
          id?: never
          inventory_type?: string
          manufacturer?: string | null
          min_stock?: number
          name: string
          notes?: string | null
          stock_quantity?: number
          taste_nature?: string | null
          unit?: string
          unit_price?: number
          updated_at?: string
          user_id?: string
        }
        Update: {
          category?: string
          clinic_id?: number
          created_at?: string
          dosage_form?: string | null
          id?: never
          inventory_type?: string
          manufacturer?: string | null
          min_stock?: number
          name?: string
          notes?: string | null
          stock_quantity?: number
          taste_nature?: string | null
          unit?: string
          unit_price?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      medical_records: {
        Row: {
          appointment_id: number | null
          clinic_id: number
          consultation_fee: number
          created_at: string
          dispense_status: string
          dispensed_at: string | null
          dispensed_by: string | null
          doctor_name: string | null
          dosage_days: number
          exam_status: string
          follow_up_at: string | null
          formula_name: string | null
          icd_diagnoses: Json
          id: number
          notes: string | null
          patient_id: number
          payment_method: string
          payment_status: string
          pharmacy_qr_token: string | null
          pharmacy_queue_date: string | null
          pharmacy_queue_number: number | null
          pharmacy_queued_at: string | null
          room: string
          symptoms: string | null
          tcm_diagnosis: string | null
          tongue_pulse: string | null
          total_amount: number
          treatment_principle: string | null
          treatment_sheet_id: number | null
          updated_at: string
          usage_instructions: string | null
          user_id: string
          visit_date: string
          vital_signs: Json
        }
        Insert: {
          appointment_id?: number | null
          clinic_id?: number
          consultation_fee?: number
          created_at?: string
          dispense_status?: string
          dispensed_at?: string | null
          dispensed_by?: string | null
          doctor_name?: string | null
          dosage_days?: number
          exam_status?: string
          follow_up_at?: string | null
          formula_name?: string | null
          icd_diagnoses?: Json
          id?: never
          notes?: string | null
          patient_id: number
          payment_method?: string
          payment_status?: string
          pharmacy_qr_token?: string | null
          pharmacy_queue_date?: string | null
          pharmacy_queue_number?: number | null
          pharmacy_queued_at?: string | null
          room?: string
          symptoms?: string | null
          tcm_diagnosis?: string | null
          tongue_pulse?: string | null
          total_amount?: number
          treatment_principle?: string | null
          treatment_sheet_id?: number | null
          updated_at?: string
          usage_instructions?: string | null
          user_id?: string
          visit_date?: string
          vital_signs?: Json
        }
        Update: {
          appointment_id?: number | null
          clinic_id?: number
          consultation_fee?: number
          created_at?: string
          dispense_status?: string
          dispensed_at?: string | null
          dispensed_by?: string | null
          doctor_name?: string | null
          dosage_days?: number
          exam_status?: string
          follow_up_at?: string | null
          formula_name?: string | null
          icd_diagnoses?: Json
          id?: never
          notes?: string | null
          patient_id?: number
          payment_method?: string
          payment_status?: string
          pharmacy_qr_token?: string | null
          pharmacy_queue_date?: string | null
          pharmacy_queue_number?: number | null
          pharmacy_queued_at?: string | null
          room?: string
          symptoms?: string | null
          tcm_diagnosis?: string | null
          tongue_pulse?: string | null
          total_amount?: number
          treatment_principle?: string | null
          treatment_sheet_id?: number | null
          updated_at?: string
          usage_instructions?: string | null
          user_id?: string
          visit_date?: string
          vital_signs?: Json
        }
        Relationships: [
          {
            foreignKeyName: 'medical_records_appointment_id_fkey'
            columns: ['appointment_id']
            isOneToOne: false
            referencedRelation: 'appointments'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'medical_records_patient_id_fkey'
            columns: ['patient_id']
            isOneToOne: false
            referencedRelation: 'patients'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'medical_records_treatment_sheet_id_fkey'
            columns: ['treatment_sheet_id']
            isOneToOne: false
            referencedRelation: 'treatment_sheets'
            referencedColumns: ['id']
          },
        ]
      }
      patients: {
        Row: {
          address: string | null
          address_district: string | null
          address_house_no: string | null
          address_province: string | null
          address_street: string | null
          address_ward: string | null
          bhyt_number: string | null
          bhyt_valid_from: string | null
          cccd: string | null
          clinic_id: number
          company_address: string | null
          company_house_no: string | null
          company_name: string | null
          company_province: string | null
          company_street: string | null
          company_ward: string | null
          constitution: string
          created_at: string
          date_of_birth: string | null
          ethnicity: string | null
          ethnicity_code: string | null
          full_name: string
          gender: string
          id: number
          medical_history: string | null
          nationality: string | null
          nationality_code: string | null
          notes: string | null
          occupation: string | null
          patient_category: string | null
          patient_code: string
          phone: string | null
          relative_info: string | null
          relative_phone: string | null
          tax_code: string | null
          updated_at: string
          user_id: string
          workplace: string | null
        }
        Insert: {
          address?: string | null
          address_district?: string | null
          address_house_no?: string | null
          address_province?: string | null
          address_street?: string | null
          address_ward?: string | null
          bhyt_number?: string | null
          bhyt_valid_from?: string | null
          cccd?: string | null
          clinic_id?: number
          company_address?: string | null
          company_house_no?: string | null
          company_name?: string | null
          company_province?: string | null
          company_street?: string | null
          company_ward?: string | null
          constitution?: string
          created_at?: string
          date_of_birth?: string | null
          ethnicity?: string | null
          ethnicity_code?: string | null
          full_name: string
          gender: string
          id?: never
          medical_history?: string | null
          nationality?: string | null
          nationality_code?: string | null
          notes?: string | null
          occupation?: string | null
          patient_category?: string | null
          patient_code: string
          phone?: string | null
          relative_info?: string | null
          relative_phone?: string | null
          tax_code?: string | null
          updated_at?: string
          user_id?: string
          workplace?: string | null
        }
        Update: {
          address?: string | null
          address_district?: string | null
          address_house_no?: string | null
          address_province?: string | null
          address_street?: string | null
          address_ward?: string | null
          bhyt_number?: string | null
          bhyt_valid_from?: string | null
          cccd?: string | null
          clinic_id?: number
          company_address?: string | null
          company_house_no?: string | null
          company_name?: string | null
          company_province?: string | null
          company_street?: string | null
          company_ward?: string | null
          constitution?: string
          created_at?: string
          date_of_birth?: string | null
          ethnicity?: string | null
          ethnicity_code?: string | null
          full_name?: string
          gender?: string
          id?: never
          medical_history?: string | null
          nationality?: string | null
          nationality_code?: string | null
          notes?: string | null
          occupation?: string | null
          patient_category?: string | null
          patient_code?: string
          phone?: string | null
          relative_info?: string | null
          relative_phone?: string | null
          tax_code?: string | null
          updated_at?: string
          user_id?: string
          workplace?: string | null
        }
        Relationships: []
      }
      prescription_items: {
        Row: {
          clinic_id: number
          created_at: string
          dosage_grams: number
          formula_item_id: number | null
          herb_id: number | null
          herb_name: string
          id: number
          medical_record_id: number
          notes: string | null
          unit_price: number
          user_id: string
        }
        Insert: {
          clinic_id?: number
          created_at?: string
          dosage_grams: number
          formula_item_id?: number | null
          herb_id?: number | null
          herb_name: string
          id?: never
          medical_record_id: number
          notes?: string | null
          unit_price?: number
          user_id?: string
        }
        Update: {
          clinic_id?: number
          created_at?: string
          dosage_grams?: number
          formula_item_id?: number | null
          herb_id?: number | null
          herb_name?: string
          id?: never
          medical_record_id?: number
          notes?: string | null
          unit_price?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'prescription_items_formula_item_id_fkey'
            columns: ['formula_item_id']
            isOneToOne: false
            referencedRelation: 'herbal_formula_items'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'prescription_items_herb_id_fkey'
            columns: ['herb_id']
            isOneToOne: false
            referencedRelation: 'herbs'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'prescription_items_medical_record_id_fkey'
            columns: ['medical_record_id']
            isOneToOne: false
            referencedRelation: 'medical_records'
            referencedColumns: ['id']
          },
        ]
      }
      profiles: {
        Row: {
          clinic_id: number | null
          clinic_name: string
          created_at: string
          email: string | null
          email_2fa_enabled: boolean
          full_name: string
          id: string
          phone: string | null
          role: string
          specialty: string
          updated_at: string
        }
        Insert: {
          clinic_id?: number | null
          clinic_name?: string
          created_at?: string
          email?: string | null
          email_2fa_enabled?: boolean
          full_name?: string
          id: string
          phone?: string | null
          role?: string
          specialty?: string
          updated_at?: string
        }
        Update: {
          clinic_id?: number | null
          clinic_name?: string
          created_at?: string
          email?: string | null
          email_2fa_enabled?: boolean
          full_name?: string
          id?: string
          phone?: string | null
          role?: string
          specialty?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'profiles_clinic_id_fkey'
            columns: ['clinic_id']
            isOneToOne: false
            referencedRelation: 'clinics'
            referencedColumns: ['id']
          },
        ]
      }
      record_treatments: {
        Row: {
          clinic_id: number
          created_at: string
          id: number
          medical_record_id: number
          notes: string | null
          sessions: number
          treatment_id: number | null
          treatment_name: string
          unit_price: number
          user_id: string
        }
        Insert: {
          clinic_id?: number
          created_at?: string
          id?: never
          medical_record_id: number
          notes?: string | null
          sessions?: number
          treatment_id?: number | null
          treatment_name: string
          unit_price?: number
          user_id?: string
        }
        Update: {
          clinic_id?: number
          created_at?: string
          id?: never
          medical_record_id?: number
          notes?: string | null
          sessions?: number
          treatment_id?: number | null
          treatment_name?: string
          unit_price?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'record_treatments_medical_record_id_fkey'
            columns: ['medical_record_id']
            isOneToOne: false
            referencedRelation: 'medical_records'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'record_treatments_treatment_id_fkey'
            columns: ['treatment_id']
            isOneToOne: false
            referencedRelation: 'treatments'
            referencedColumns: ['id']
          },
        ]
      }
      treatments: {
        Row: {
          category: string
          clinic_id: number
          created_at: string
          description: string | null
          duration_minutes: number
          id: number
          is_active: boolean
          name: string
          price: number
          service_code: string | null
          service_type: string
          updated_at: string
          user_id: string
        }
        Insert: {
          category?: string
          clinic_id?: number
          created_at?: string
          description?: string | null
          duration_minutes?: number
          id?: never
          is_active?: boolean
          name: string
          price?: number
          service_code?: string | null
          service_type?: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          category?: string
          clinic_id?: number
          created_at?: string
          description?: string | null
          duration_minutes?: number
          id?: never
          is_active?: boolean
          name?: string
          price?: number
          service_code?: string | null
          service_type?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      pill_prescription_items: {
        Row: {
          clinic_id: number
          created_at: string
          herb_id: number | null
          id: number
          item_type: string
          medical_record_id: number
          medicine_name: string
          quantity: string
          unit_price: number
          usage_instructions: string | null
          user_id: string
        }
        Insert: {
          clinic_id?: number
          created_at?: string
          herb_id?: number | null
          id?: never
          item_type?: string
          medical_record_id: number
          medicine_name: string
          quantity: string
          unit_price?: number
          usage_instructions?: string | null
          user_id?: string
        }
        Update: {
          clinic_id?: number
          created_at?: string
          herb_id?: number | null
          id?: never
          item_type?: string
          medical_record_id?: number
          medicine_name?: string
          quantity?: string
          unit_price?: number
          usage_instructions?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'pill_prescription_items_herb_id_fkey'
            columns: ['herb_id']
            isOneToOne: false
            referencedRelation: 'herbs'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pill_prescription_items_medical_record_id_fkey'
            columns: ['medical_record_id']
            isOneToOne: false
            referencedRelation: 'medical_records'
            referencedColumns: ['id']
          },
        ]
      }
      record_medical_supplies: {
        Row: {
          clinic_id: number
          created_at: string
          herb_id: number | null
          id: number
          medical_record_id: number
          notes: string | null
          quantity: number
          supply_name: string
          unit: string
          unit_price: number
          user_id: string
        }
        Insert: {
          clinic_id?: number
          created_at?: string
          herb_id?: number | null
          id?: never
          medical_record_id: number
          notes?: string | null
          quantity?: number
          supply_name: string
          unit?: string
          unit_price?: number
          user_id?: string
        }
        Update: {
          clinic_id?: number
          created_at?: string
          herb_id?: number | null
          id?: never
          medical_record_id?: number
          notes?: string | null
          quantity?: number
          supply_name?: string
          unit?: string
          unit_price?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'record_medical_supplies_herb_id_fkey'
            columns: ['herb_id']
            isOneToOne: false
            referencedRelation: 'herbs'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'record_medical_supplies_medical_record_id_fkey'
            columns: ['medical_record_id']
            isOneToOne: false
            referencedRelation: 'medical_records'
            referencedColumns: ['id']
          },
        ]
      }
      clinic_invoice_settings: {
        Row: {
          bank_account: string | null
          bank_name: string | null
          clinic_id: number
          created_at: string
          default_vat_rate: string
          id: number
          invoice_series: string
          invoice_type: string
          next_invoice_number: number
          provider: string
          provider_api_url: string | null
          provider_branch_code: string
          provider_has_credentials: boolean
          provider_has_password: boolean
          provider_is_sandbox: boolean
          provider_issue_mode: string
          provider_last_tested_at: string | null
          provider_template_code: string | null
          provider_username: string | null
          seller_address: string | null
          seller_email: string | null
          seller_name: string
          seller_phone: string | null
          seller_tax_code: string | null
          updated_at: string
        }
        Insert: {
          bank_account?: string | null
          bank_name?: string | null
          clinic_id?: number
          created_at?: string
          default_vat_rate?: string
          id?: never
          invoice_series?: string
          invoice_type?: string
          next_invoice_number?: number
          provider?: string
          provider_api_url?: string | null
          provider_branch_code?: string
          provider_has_credentials?: boolean
          provider_has_password?: boolean
          provider_is_sandbox?: boolean
          provider_issue_mode?: string
          provider_last_tested_at?: string | null
          provider_template_code?: string | null
          provider_username?: string | null
          seller_address?: string | null
          seller_email?: string | null
          seller_name?: string
          seller_phone?: string | null
          seller_tax_code?: string | null
          updated_at?: string
        }
        Update: {
          bank_account?: string | null
          bank_name?: string | null
          clinic_id?: number
          created_at?: string
          default_vat_rate?: string
          id?: never
          invoice_series?: string
          invoice_type?: string
          next_invoice_number?: number
          provider?: string
          provider_api_url?: string | null
          provider_branch_code?: string
          provider_has_credentials?: boolean
          provider_has_password?: boolean
          provider_is_sandbox?: boolean
          provider_issue_mode?: string
          provider_last_tested_at?: string | null
          provider_template_code?: string | null
          provider_username?: string | null
          seller_address?: string | null
          seller_email?: string | null
          seller_name?: string
          seller_phone?: string | null
          seller_tax_code?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'clinic_invoice_settings_clinic_id_fkey'
            columns: ['clinic_id']
            isOneToOne: true
            referencedRelation: 'clinics'
            referencedColumns: ['id']
          },
        ]
      }
      clinic_backups: {
        Row: {
          backup_type: string
          checksum_sha256: string
          clinic_id: number
          created_at: string
          created_by: string | null
          created_by_name: string | null
          gdrive_error: string | null
          gdrive_file_id: string | null
          gdrive_file_name: string | null
          gdrive_file_url: string | null
          gdrive_status: string
          gdrive_synced_at: string | null
          id: number
          notes: string | null
          payload: Json
          record_counts: Json
          size_bytes: number
          status: string
        }
        Insert: never
        Update: never
        Relationships: [
          {
            foreignKeyName: 'clinic_backups_clinic_id_fkey'
            columns: ['clinic_id']
            isOneToOne: false
            referencedRelation: 'clinics'
            referencedColumns: ['id']
          },
        ]
      }
      medical_audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          actor_name: string | null
          actor_role: string | null
          changed_fields: string[]
          clinic_id: number
          created_at: string
          id: number
          new_data: Json | null
          old_data: Json | null
          patient_id: number | null
          patient_name: string | null
          record_id: string
          summary: string
          table_name: string
        }
        Insert: never
        Update: never
        Relationships: [
          {
            foreignKeyName: 'medical_audit_logs_clinic_id_fkey'
            columns: ['clinic_id']
            isOneToOne: false
            referencedRelation: 'clinics'
            referencedColumns: ['id']
          },
        ]
      }
      invoices: {
        Row: {
          buyer_address: string | null
          buyer_cccd: string | null
          buyer_company: string | null
          buyer_email: string | null
          buyer_name: string
          buyer_phone: string | null
          buyer_tax_code: string | null
          cancel_reason: string | null
          clinic_id: number
          cqt_code: string | null
          created_at: string
          external_invoice_id: string | null
          external_key_api: string | null
          external_last_error: string | null
          external_status_code: number | null
          external_synced_at: string | null
          id: number
          invoice_number: string
          invoice_series: string
          invoice_type: string
          issued_at: string
          lookup_code: string
          medical_record_id: number | null
          notes: string | null
          patient_id: number | null
          payment_method: string
          provider: string
          provider_sync_status: string
          seller_address: string | null
          seller_bank_account: string | null
          seller_bank_name: string | null
          seller_name: string
          seller_phone: string | null
          seller_tax_code: string | null
          status: string
          subtotal: number
          total_amount: number
          updated_at: string
          user_id: string
          vat_amount: number
        }
        Insert: {
          buyer_address?: string | null
          buyer_cccd?: string | null
          buyer_company?: string | null
          buyer_email?: string | null
          buyer_name: string
          buyer_phone?: string | null
          buyer_tax_code?: string | null
          cancel_reason?: string | null
          clinic_id?: number
          cqt_code?: string | null
          created_at?: string
          external_invoice_id?: string | null
          external_key_api?: string | null
          external_last_error?: string | null
          external_status_code?: number | null
          external_synced_at?: string | null
          id?: never
          invoice_number: string
          invoice_series: string
          invoice_type?: string
          issued_at?: string
          lookup_code: string
          medical_record_id?: number | null
          notes?: string | null
          patient_id?: number | null
          payment_method?: string
          provider?: string
          provider_sync_status?: string
          seller_address?: string | null
          seller_bank_account?: string | null
          seller_bank_name?: string | null
          seller_name: string
          seller_phone?: string | null
          seller_tax_code?: string | null
          status?: string
          subtotal?: number
          total_amount?: number
          updated_at?: string
          user_id?: string
          vat_amount?: number
        }
        Update: {
          buyer_address?: string | null
          buyer_cccd?: string | null
          buyer_company?: string | null
          buyer_email?: string | null
          buyer_name?: string
          buyer_phone?: string | null
          buyer_tax_code?: string | null
          cancel_reason?: string | null
          clinic_id?: number
          cqt_code?: string | null
          created_at?: string
          external_invoice_id?: string | null
          external_key_api?: string | null
          external_last_error?: string | null
          external_status_code?: number | null
          external_synced_at?: string | null
          id?: never
          invoice_number?: string
          invoice_series?: string
          invoice_type?: string
          issued_at?: string
          lookup_code?: string
          medical_record_id?: number | null
          notes?: string | null
          patient_id?: number | null
          payment_method?: string
          provider?: string
          provider_sync_status?: string
          seller_address?: string | null
          seller_bank_account?: string | null
          seller_bank_name?: string | null
          seller_name?: string
          seller_phone?: string | null
          seller_tax_code?: string | null
          status?: string
          subtotal?: number
          total_amount?: number
          updated_at?: string
          user_id?: string
          vat_amount?: number
        }
        Relationships: [
          {
            foreignKeyName: 'invoices_patient_id_fkey'
            columns: ['patient_id']
            isOneToOne: false
            referencedRelation: 'patients'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'invoices_medical_record_id_fkey'
            columns: ['medical_record_id']
            isOneToOne: false
            referencedRelation: 'medical_records'
            referencedColumns: ['id']
          },
        ]
      }
      invoice_items: {
        Row: {
          amount_before_tax: number
          clinic_id: number
          created_at: string
          id: number
          invoice_id: number
          item_code: string | null
          item_name: string
          line_no: number
          line_total: number
          quantity: number
          unit: string
          unit_price: number
          user_id: string
          vat_amount: number
          vat_rate: string
        }
        Insert: {
          amount_before_tax?: number
          clinic_id?: number
          created_at?: string
          id?: never
          invoice_id: number
          item_code?: string | null
          item_name: string
          line_no?: number
          line_total?: number
          quantity?: number
          unit?: string
          unit_price?: number
          user_id?: string
          vat_amount?: number
          vat_rate?: string
        }
        Update: {
          amount_before_tax?: number
          clinic_id?: number
          created_at?: string
          id?: never
          invoice_id?: number
          item_code?: string | null
          item_name?: string
          line_no?: number
          line_total?: number
          quantity?: number
          unit?: string
          unit_price?: number
          user_id?: string
          vat_amount?: number
          vat_rate?: string
        }
        Relationships: [
          {
            foreignKeyName: 'invoice_items_invoice_id_fkey'
            columns: ['invoice_id']
            isOneToOne: false
            referencedRelation: 'invoices'
            referencedColumns: ['id']
          },
        ]
      }
      diseases: {
        Row: {
          catalog_type: string
          chapter_code: string | null
          clinic_id: number
          coding_guidance: string | null
          created_at: string
          dagger_asterisk: string | null
          description: string
          disease_group: string | null
          group_code: string | null
          group_name: string | null
          icd_code: string
          id: number
          is_active: boolean
          is_chronic: boolean
          is_custom: boolean
          is_favorite: boolean
          is_leaf: boolean
          mortality_only: boolean
          name_en: string | null
          name_vi: string
          not_primary_diagnosis: boolean
          notes: string | null
          replaced_by: string | null
          section_id: string | null
          sex_restriction: string | null
          source_standard: string
          superseded: boolean
          type_code: string | null
          updated_at: string
          user_id: string
          yhct_name: string | null
        }
        Insert: {
          catalog_type?: string
          chapter_code?: string | null
          clinic_id?: number
          coding_guidance?: string | null
          created_at?: string
          dagger_asterisk?: string | null
          description?: string
          disease_group?: string | null
          group_code?: string | null
          group_name?: string | null
          icd_code: string
          id?: never
          is_active?: boolean
          is_chronic?: boolean
          is_custom?: boolean
          is_favorite?: boolean
          is_leaf?: boolean
          mortality_only?: boolean
          name_en?: string | null
          name_vi: string
          not_primary_diagnosis?: boolean
          notes?: string | null
          replaced_by?: string | null
          section_id?: string | null
          sex_restriction?: string | null
          source_standard?: string
          superseded?: boolean
          type_code?: string | null
          updated_at?: string
          user_id?: string
          yhct_name?: string | null
        }
        Update: {
          catalog_type?: string
          chapter_code?: string | null
          clinic_id?: number
          coding_guidance?: string | null
          created_at?: string
          dagger_asterisk?: string | null
          description?: string
          disease_group?: string | null
          group_code?: string | null
          group_name?: string | null
          icd_code?: string
          id?: never
          is_active?: boolean
          is_chronic?: boolean
          is_custom?: boolean
          is_favorite?: boolean
          is_leaf?: boolean
          mortality_only?: boolean
          name_en?: string | null
          name_vi?: string
          not_primary_diagnosis?: boolean
          notes?: string | null
          replaced_by?: string | null
          section_id?: string | null
          sex_restriction?: string | null
          source_standard?: string
          superseded?: boolean
          type_code?: string | null
          updated_at?: string
          user_id?: string
          yhct_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'diseases_clinic_id_fkey'
            columns: ['clinic_id']
            isOneToOne: false
            referencedRelation: 'clinics'
            referencedColumns: ['id']
          },
        ]
      }
      outpatient_medical_charts: {
        Row: {
          admission_date: string
          archive_number: string | null
          chart_number: string
          clinic_id: number
          created_at: string
          department: string | null
          discharge_date: string | null
          form_data: Json
          id: number
          main_diagnosis_yhct: string | null
          main_diagnosis_yhct_code: string | null
          main_diagnosis_yhhd: string | null
          main_diagnosis_yhhd_code: string | null
          patient_id: number
          room: string | null
          status: string
          treatment_result: string | null
          treatment_sheets: Json
          updated_at: string
          user_id: string
        }
        Insert: {
          admission_date?: string
          archive_number?: string | null
          chart_number: string
          clinic_id?: number
          created_at?: string
          department?: string | null
          discharge_date?: string | null
          form_data?: Json
          id?: never
          main_diagnosis_yhct?: string | null
          main_diagnosis_yhct_code?: string | null
          main_diagnosis_yhhd?: string | null
          main_diagnosis_yhhd_code?: string | null
          patient_id: number
          room?: string | null
          status?: string
          treatment_result?: string | null
          treatment_sheets?: Json
          updated_at?: string
          user_id?: string
        }
        Update: {
          admission_date?: string
          archive_number?: string | null
          chart_number?: string
          clinic_id?: number
          created_at?: string
          department?: string | null
          discharge_date?: string | null
          form_data?: Json
          id?: never
          main_diagnosis_yhct?: string | null
          main_diagnosis_yhct_code?: string | null
          main_diagnosis_yhhd?: string | null
          main_diagnosis_yhhd_code?: string | null
          patient_id?: number
          room?: string | null
          status?: string
          treatment_result?: string | null
          treatment_sheets?: Json
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'outpatient_medical_charts_patient_id_fkey'
            columns: ['patient_id']
            isOneToOne: false
            referencedRelation: 'patients'
            referencedColumns: ['id']
          },
        ]
      }
      clinical_templates: {
        Row: {
          chart_data: Json
          clinic_id: number
          created_at: string
          icd_diagnoses: Json
          id: number
          name: string
          notes: string | null
          other_orders: string | null
          progression: string | null
          treatment_principle: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          chart_data?: Json
          clinic_id?: number
          created_at?: string
          icd_diagnoses?: Json
          id?: never
          name: string
          notes?: string | null
          other_orders?: string | null
          progression?: string | null
          treatment_principle?: string | null
          updated_at?: string
          user_id?: string
        }
        Update: {
          chart_data?: Json
          clinic_id?: number
          created_at?: string
          icd_diagnoses?: Json
          id?: never
          name?: string
          notes?: string | null
          other_orders?: string | null
          progression?: string | null
          treatment_principle?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'clinical_templates_clinic_id_fkey'
            columns: ['clinic_id']
            isOneToOne: false
            referencedRelation: 'clinics'
            referencedColumns: ['id']
          },
        ]
      }
      chart_diseases: {
        Row: {
          chart_id: number
          clinic_id: number
          created_at: string
          disease_id: number
          id: number
          is_primary: boolean
          user_id: string
        }
        Insert: {
          chart_id: number
          clinic_id?: number
          created_at?: string
          disease_id: number
          id?: never
          is_primary?: boolean
          user_id?: string
        }
        Update: {
          chart_id?: number
          clinic_id?: number
          created_at?: string
          disease_id?: number
          id?: never
          is_primary?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'chart_diseases_chart_id_fkey'
            columns: ['chart_id']
            isOneToOne: false
            referencedRelation: 'outpatient_medical_charts'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'chart_diseases_clinic_id_fkey'
            columns: ['clinic_id']
            isOneToOne: false
            referencedRelation: 'clinics'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'chart_diseases_disease_id_fkey'
            columns: ['disease_id']
            isOneToOne: false
            referencedRelation: 'diseases'
            referencedColumns: ['id']
          },
        ]
      }
      treatment_sheets: {
        Row: {
          bed: string | null
          chart_id: number
          clinic_id: number
          created_at: string
          doctor_name: string | null
          id: number
          sheet_number: number
          updated_at: string
          user_id: string
        }
        Insert: {
          bed?: string | null
          chart_id: number
          clinic_id?: number
          created_at?: string
          doctor_name?: string | null
          id?: never
          sheet_number?: number
          updated_at?: string
          user_id?: string
        }
        Update: {
          bed?: string | null
          chart_id?: number
          clinic_id?: number
          created_at?: string
          doctor_name?: string | null
          id?: never
          sheet_number?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'treatment_sheets_chart_id_fkey'
            columns: ['chart_id']
            isOneToOne: true
            referencedRelation: 'outpatient_medical_charts'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'treatment_sheets_clinic_id_fkey'
            columns: ['clinic_id']
            isOneToOne: false
            referencedRelation: 'clinics'
            referencedColumns: ['id']
          },
        ]
      }
      herbal_formulas: {
        Row: {
          category: string | null
          clinic_id: number
          created_at: string
          decoction_instructions: string | null
          description: string | null
          id: number
          indications: string | null
          name: string
          updated_at: string
          user_id: string
        }
        Insert: {
          category?: string | null
          clinic_id?: number
          created_at?: string
          decoction_instructions?: string | null
          description?: string | null
          id?: never
          indications?: string | null
          name: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          category?: string | null
          clinic_id?: number
          created_at?: string
          decoction_instructions?: string | null
          description?: string | null
          id?: never
          indications?: string | null
          name?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'herbal_formulas_clinic_id_fkey'
            columns: ['clinic_id']
            isOneToOne: false
            referencedRelation: 'clinics'
            referencedColumns: ['id']
          },
        ]
      }
      herbal_formula_items: {
        Row: {
          clinic_id: number
          created_at: string
          default_grams: number
          formula_id: number
          herb_id: number | null
          herb_name: string
          id: number
          notes: string | null
          sort_order: number
          user_id: string
        }
        Insert: {
          clinic_id?: number
          created_at?: string
          default_grams?: number
          formula_id: number
          herb_id?: number | null
          herb_name?: string
          id?: never
          notes?: string | null
          sort_order?: number
          user_id?: string
        }
        Update: {
          clinic_id?: number
          created_at?: string
          default_grams?: number
          formula_id?: number
          herb_id?: number | null
          herb_name?: string
          id?: never
          notes?: string | null
          sort_order?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'herbal_formula_items_clinic_id_fkey'
            columns: ['clinic_id']
            isOneToOne: false
            referencedRelation: 'clinics'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'herbal_formula_items_formula_id_fkey'
            columns: ['formula_id']
            isOneToOne: false
            referencedRelation: 'herbal_formulas'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'herbal_formula_items_herb_id_fkey'
            columns: ['herb_id']
            isOneToOne: false
            referencedRelation: 'herbs'
            referencedColumns: ['id']
          },
        ]
      }
      national_prescriptions: {
        Row: {
          advice: string | null
          cancel_reason: string | null
          clinic_id: number
          created_at: string
          diagnosis_code: string | null
          diagnosis_name: string | null
          doctor_code: string | null
          doctor_name: string | null
          dosage_days: number
          facility_address: string | null
          facility_code: string | null
          facility_name: string
          facility_phone: string | null
          follow_up_date: string | null
          formula_name: string | null
          guardian_info: string | null
          id: number
          medical_record_id: number | null
          patient_address: string | null
          patient_bhyt: string | null
          patient_cccd: string | null
          patient_dob: string | null
          patient_gender: string | null
          patient_id: number
          patient_name: string
          patient_phone: string | null
          patient_weight: number | null
          prescribed_at: string
          prescription_code: string
          prescription_type: string
          status: string
          synced_at: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          advice?: string | null
          cancel_reason?: string | null
          clinic_id?: number
          created_at?: string
          diagnosis_code?: string | null
          diagnosis_name?: string | null
          doctor_code?: string | null
          doctor_name?: string | null
          dosage_days?: number
          facility_address?: string | null
          facility_code?: string | null
          facility_name: string
          facility_phone?: string | null
          follow_up_date?: string | null
          formula_name?: string | null
          guardian_info?: string | null
          id?: never
          medical_record_id?: number | null
          patient_address?: string | null
          patient_bhyt?: string | null
          patient_cccd?: string | null
          patient_dob?: string | null
          patient_gender?: string | null
          patient_id: number
          patient_name: string
          patient_phone?: string | null
          patient_weight?: number | null
          prescribed_at?: string
          prescription_code: string
          prescription_type?: string
          status?: string
          synced_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Update: {
          advice?: string | null
          cancel_reason?: string | null
          clinic_id?: number
          created_at?: string
          diagnosis_code?: string | null
          diagnosis_name?: string | null
          doctor_code?: string | null
          doctor_name?: string | null
          dosage_days?: number
          facility_address?: string | null
          facility_code?: string | null
          facility_name?: string
          facility_phone?: string | null
          follow_up_date?: string | null
          formula_name?: string | null
          guardian_info?: string | null
          id?: never
          medical_record_id?: number | null
          patient_address?: string | null
          patient_bhyt?: string | null
          patient_cccd?: string | null
          patient_dob?: string | null
          patient_gender?: string | null
          patient_id?: number
          patient_name?: string
          patient_phone?: string | null
          patient_weight?: number | null
          prescribed_at?: string
          prescription_code?: string
          prescription_type?: string
          status?: string
          synced_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'national_prescriptions_clinic_id_fkey'
            columns: ['clinic_id']
            isOneToOne: false
            referencedRelation: 'clinics'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'national_prescriptions_patient_id_fkey'
            columns: ['patient_id']
            isOneToOne: false
            referencedRelation: 'patients'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'national_prescriptions_medical_record_id_fkey'
            columns: ['medical_record_id']
            isOneToOne: false
            referencedRelation: 'medical_records'
            referencedColumns: ['id']
          },
        ]
      }
      national_prescription_items: {
        Row: {
          clinic_id: number
          created_at: string
          dosage_per_day: number | null
          id: number
          item_type: string
          line_no: number
          medicine_code: string | null
          medicine_name: string
          prescription_id: number
          quantity: number
          unit: string
          usage_instructions: string | null
          user_id: string
        }
        Insert: {
          clinic_id?: number
          created_at?: string
          dosage_per_day?: number | null
          id?: never
          item_type?: string
          line_no?: number
          medicine_code?: string | null
          medicine_name: string
          prescription_id: number
          quantity?: number
          unit?: string
          usage_instructions?: string | null
          user_id?: string
        }
        Update: {
          clinic_id?: number
          created_at?: string
          dosage_per_day?: number | null
          id?: never
          item_type?: string
          line_no?: number
          medicine_code?: string | null
          medicine_name?: string
          prescription_id?: number
          quantity?: number
          unit?: string
          usage_instructions?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'national_prescription_items_clinic_id_fkey'
            columns: ['clinic_id']
            isOneToOne: false
            referencedRelation: 'clinics'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'national_prescription_items_prescription_id_fkey'
            columns: ['prescription_id']
            isOneToOne: false
            referencedRelation: 'national_prescriptions'
            referencedColumns: ['id']
          },
        ]
      }
      doctor_signatures: {
        Row: {
          clinic_id: number
          created_at: string
          doctor_name: string
          id: number
          is_active: boolean
          is_default: boolean
          notes: string | null
          profile_id: string | null
          signature_data_url: string
          title: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          clinic_id?: number
          created_at?: string
          doctor_name: string
          id?: never
          is_active?: boolean
          is_default?: boolean
          notes?: string | null
          profile_id?: string | null
          signature_data_url: string
          title?: string | null
          updated_at?: string
          user_id?: string
        }
        Update: {
          clinic_id?: number
          created_at?: string
          doctor_name?: string
          id?: never
          is_active?: boolean
          is_default?: boolean
          notes?: string | null
          profile_id?: string | null
          signature_data_url?: string
          title?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'doctor_signatures_clinic_id_fkey'
            columns: ['clinic_id']
            isOneToOne: false
            referencedRelation: 'clinics'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'doctor_signatures_profile_id_fkey'
            columns: ['profile_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      allocate_next_invoice_number: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      checkin_pharmacy_queue: {
        Args: {
          p_code: string
        }
        Returns: Json
      }
      create_clinic_user: {
        Args: {
          p_email: string
          p_full_name: string
          p_password: string
          p_phone?: string | null
          p_role?: string
          p_specialty?: string
        }
        Returns: Json
      }
      deduct_herb_stock: {
        Args: {
          p_herb_id: number
          p_used_qty: number
        }
        Returns: number | null
      }
      export_medical_supplies: {
        Args: {
          p_items: Json
        }
        Returns: Json
      }
      lookup_public_invoice: {
        Args: {
          p_code: string
        }
        Returns: Json
      }
      sync_prescription_stock: {
        Args: {
          p_medical_record_id: number
        }
        Returns: Json
      }
      create_clinic_backup: {
        Args: {
          p_notes?: string | null
        }
        Returns: Json
      }
      get_email_2fa_status: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      mark_email_2fa_verified: {
        Args: {
          p_enable?: boolean | null
        }
        Returns: Json
      }
      disable_email_2fa: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_clinic_invoice_public_config: {
        Args: Record<PropertyKey, never>
        Returns: {
          seller_name: string
          seller_tax_code: string | null
          seller_address: string | null
          seller_phone: string | null
          seller_email: string | null
          bank_account: string | null
          bank_name: string | null
          invoice_type: string
          invoice_series: string
          next_invoice_number: number
          default_vat_rate: string
          provider: string
          provider_is_sandbox: boolean
          provider_issue_mode: string
          provider_configured: boolean
        }[]
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

export type Clinic = Database['public']['Tables']['clinics']['Row']
export type ClinicRoom = Database['public']['Tables']['clinic_rooms']['Row']
export type Profile = Database['public']['Tables']['profiles']['Row']
export type Patient = Database['public']['Tables']['patients']['Row']
export type Appointment = Database['public']['Tables']['appointments']['Row']
export type Herb = Database['public']['Tables']['herbs']['Row']
export type Treatment = Database['public']['Tables']['treatments']['Row']
export type MedicalRecord = Database['public']['Tables']['medical_records']['Row']
export type PrescriptionItem = Database['public']['Tables']['prescription_items']['Row']
export type PillPrescriptionItem = Database['public']['Tables']['pill_prescription_items']['Row']
export type RecordMedicalSupply = Database['public']['Tables']['record_medical_supplies']['Row']
export type RecordTreatment = Database['public']['Tables']['record_treatments']['Row']
export type ClinicInvoiceSettings = Database['public']['Tables']['clinic_invoice_settings']['Row']
export type ClinicInvoicePublicConfig =
  Database['public']['Functions']['get_clinic_invoice_public_config']['Returns'][number]
export type Invoice = Database['public']['Tables']['invoices']['Row']
export type InvoiceItem = Database['public']['Tables']['invoice_items']['Row']
export type Disease = Database['public']['Tables']['diseases']['Row']
export type OutpatientMedicalChart =
  Database['public']['Tables']['outpatient_medical_charts']['Row']
export type ClinicalTemplate = Database['public']['Tables']['clinical_templates']['Row']
export type ChartDisease = Database['public']['Tables']['chart_diseases']['Row']
export type TreatmentSheet = Database['public']['Tables']['treatment_sheets']['Row']
export type HerbalFormula = Database['public']['Tables']['herbal_formulas']['Row']
export type HerbalFormulaItem = Database['public']['Tables']['herbal_formula_items']['Row']
export type NationalPrescription = Database['public']['Tables']['national_prescriptions']['Row']
export type NationalPrescriptionItem =
  Database['public']['Tables']['national_prescription_items']['Row']
export type DoctorSignature = Database['public']['Tables']['doctor_signatures']['Row']
export type MedicalAuditLog = Database['public']['Tables']['medical_audit_logs']['Row']
export type ClinicBackup = Database['public']['Tables']['clinic_backups']['Row']
